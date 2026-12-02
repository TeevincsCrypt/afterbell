import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "./env";

/**
 * Persistence layer.
 *  - SupabaseStore: Postgres tables from supabase/migrations (durable; production).
 *  - FileStore: JSON files on local disk (development / single-instance demo). On serverless hosts this is
 *    ephemeral and the UI labels it as such.
 * All access is scoped by owner_id, which is always derived server-side from a verified session.
 */

export type Collection =
  | "agents"
  | "research_reports"
  | "rebalancing_proposals"
  | "audit_logs"
  | "risk_alerts"
  | "portfolio_snapshots"
  | "simulated_holdings"
  | "approval_records"
  | "transaction_records";

export interface BaseDoc {
  id: string;
  ownerId: string;
  agentId?: string;
  createdAt: string;
}

export interface Store {
  kind: "supabase" | "file";
  durable: boolean;
  list<T extends BaseDoc>(col: Collection, filter: { ownerId: string; agentId?: string }, limit?: number): Promise<T[]>;
  get<T extends BaseDoc>(col: Collection, id: string, ownerId: string): Promise<T | null>;
  insert<T extends BaseDoc>(col: Collection, doc: T): Promise<T>;
  update<T extends BaseDoc>(col: Collection, doc: T): Promise<T>;
  deleteOwner(ownerId: string): Promise<void>;
  upsertWalletProfile(address: string, chainId: number): Promise<void>;
}

// ------------------------------------------------------------------ file store

type FileDB = Record<Collection, Record<string, BaseDoc>> & { wallet_profiles?: Record<string, unknown> };

class FileStore implements Store {
  kind = "file" as const;
  durable = !process.env.VERCEL;
  private cache: FileDB | null = null;
  private file = path.join(serverEnv.dataDir, "afterbell-db.json");
  private writing: Promise<void> = Promise.resolve();

  private async load(): Promise<FileDB> {
    if (this.cache) return this.cache;
    try {
      this.cache = JSON.parse(await fs.readFile(this.file, "utf8")) as FileDB;
    } catch {
      this.cache = {} as FileDB;
    }
    return this.cache;
  }

  private async persist() {
    const snapshot = JSON.stringify(this.cache);
    this.writing = this.writing.then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, snapshot);
      await fs.rename(tmp, this.file);
    });
    await this.writing;
  }

  private async table(col: Collection) {
    const db = await this.load();
    db[col] ??= {};
    return db[col];
  }

  async list<T extends BaseDoc>(col: Collection, filter: { ownerId: string; agentId?: string }, limit = 500) {
    const t = await this.table(col);
    return (Object.values(t) as T[])
      .filter((d) => d.ownerId === filter.ownerId && (!filter.agentId || d.agentId === filter.agentId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((d) => structuredClone(d));
  }

  async get<T extends BaseDoc>(col: Collection, id: string, ownerId: string) {
    const d = (await this.table(col))[id] as T | undefined;
    return d && d.ownerId === ownerId ? structuredClone(d) : null;
  }

  async insert<T extends BaseDoc>(col: Collection, doc: T) {
    (await this.table(col))[doc.id] = structuredClone(doc);
    await this.persist();
    return doc;
  }

  async update<T extends BaseDoc>(col: Collection, doc: T) {
    const t = await this.table(col);
    const existing = t[doc.id];
    if (!existing || existing.ownerId !== doc.ownerId) throw new Error("Not found");
    t[doc.id] = structuredClone(doc);
    await this.persist();
    return doc;
  }

  async deleteOwner(ownerId: string) {
    const db = await this.load();
    for (const col of Object.keys(db) as Collection[]) {
      if (col === ("wallet_profiles" as Collection)) continue;
      for (const [id, d] of Object.entries(db[col] ?? {})) if (d.ownerId === ownerId) delete db[col][id];
    }
    await this.persist();
  }

  async upsertWalletProfile(address: string, chainId: number) {
    const db = await this.load();
    db.wallet_profiles ??= {};
    const now = new Date().toISOString();
    const prev = db.wallet_profiles[address] as { createdAt?: string } | undefined;
    db.wallet_profiles[address] = { address, chainId, createdAt: prev?.createdAt ?? now, lastSignInAt: now };
    await this.persist();
  }
}

// ------------------------------------------------------------------ supabase store

/** Columns extracted from the document for indexing / RLS. The full document lives in `payload`. */
const EXTRACT: Record<Collection, (d: Record<string, unknown>) => Record<string, unknown>> = {
  agents: (d) => ({ name: d.name, status: d.status, mode: d.mode, mandate_hash: d.mandateHash }),
  research_reports: (d) => ({ confidence: d.confidence }),
  rebalancing_proposals: (d) => ({ status: d.status, expires_at: d.expiresAt, kind: d.kind }),
  audit_logs: (d) => ({ actor: d.actor, type: d.type, tx_hash: d.txHash ?? null }),
  risk_alerts: (d) => ({ severity: d.severity, type: d.type, resolved: d.resolved }),
  portfolio_snapshots: (d) => ({ total_value_usd: d.totalValueUsd }),
  simulated_holdings: () => ({}),
  approval_records: (d) => ({ proposal_id: d.proposalId, action: d.action }),
  transaction_records: (d) => ({ proposal_id: d.proposalId ?? null, kind: d.kind, chain_id: d.chainId, tx_hash: d.hash, status: d.status }),
};

class SupabaseStore implements Store {
  kind = "supabase" as const;
  durable = true;
  private db: SupabaseClient;

  constructor(url: string, key: string) {
    this.db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  private row(col: Collection, d: BaseDoc) {
    return {
      id: d.id,
      owner_id: d.ownerId,
      agent_id: d.agentId ?? null,
      created_at: d.createdAt,
      payload: d,
      ...EXTRACT[col](d as unknown as Record<string, unknown>),
    };
  }

  async list<T extends BaseDoc>(col: Collection, filter: { ownerId: string; agentId?: string }, limit = 500) {
    let q = this.db.from(col).select("payload").eq("owner_id", filter.ownerId);
    if (filter.agentId) q = q.eq("agent_id", filter.agentId);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(limit);
    if (error) throw new Error(`supabase list ${col}: ${error.message}`);
    return (data ?? []).map((r) => r.payload as T);
  }

  async get<T extends BaseDoc>(col: Collection, id: string, ownerId: string) {
    const { data, error } = await this.db.from(col).select("payload").eq("id", id).eq("owner_id", ownerId).maybeSingle();
    if (error) throw new Error(`supabase get ${col}: ${error.message}`);
    return ((data?.payload as T | undefined) ?? null) as T | null;
  }

  async insert<T extends BaseDoc>(col: Collection, doc: T) {
    const { error } = await this.db.from(col).insert(this.row(col, doc));
    if (error) throw new Error(`supabase insert ${col}: ${error.message}`);
    return doc;
  }

  async update<T extends BaseDoc>(col: Collection, doc: T) {
    const { id, owner_id, ...rest } = this.row(col, doc);
    const { error, count } = await this.db
      .from(col)
      .update({ ...rest, updated_at: new Date().toISOString() }, { count: "exact" })
      .eq("id", id)
      .eq("owner_id", owner_id);
    if (error) throw new Error(`supabase update ${col}: ${error.message}`);
    if (count === 0) throw new Error("Not found");
    return doc;
  }

  async deleteOwner(ownerId: string) {
    const cols: Collection[] = [
      "transaction_records", "approval_records", "rebalancing_proposals", "research_reports", "audit_logs",
      "risk_alerts", "portfolio_snapshots", "simulated_holdings", "agents",
    ];
    for (const col of cols) {
      const { error } = await this.db.from(col).delete().eq("owner_id", ownerId);
      if (error) throw new Error(`supabase delete ${col}: ${error.message}`);
    }
  }

  async upsertWalletProfile(address: string, chainId: number) {
    const now = new Date().toISOString();
    const { data: existing } = await this.db.from("wallet_profiles").select("user_id").eq("address", address).maybeSingle();
    let userId = existing?.user_id as string | undefined;
    if (!userId) {
      const { data, error } = await this.db.from("users").insert({}).select("id").single();
      if (error) throw new Error(`supabase users: ${error.message}`);
      userId = data.id as string;
    }
    const { error } = await this.db
      .from("wallet_profiles")
      .upsert({ address, user_id: userId, last_chain_id: chainId, last_sign_in_at: now }, { onConflict: "address" });
    if (error) throw new Error(`supabase wallet_profiles: ${error.message}`);
  }
}

let store: Store | null = null;
export function getStore(): Store {
  if (store) return store;
  const created: Store =
    serverEnv.supabaseUrl && serverEnv.supabaseServiceKey
      ? new SupabaseStore(serverEnv.supabaseUrl, serverEnv.supabaseServiceKey)
      : new FileStore();
  store = created;
  return created;
}
