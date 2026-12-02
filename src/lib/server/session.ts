import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getSessionSecret } from "./env";
import type { WorkspaceMode } from "../types";

/**
 * Stateless, HMAC-signed session cookies (httpOnly, sameSite=lax, secure in production).
 *  - ab_wallet: a wallet address proven via a SIWE (EIP-4361) signature.
 *  - ab_demo:   a random demo workspace id (no wallet, simulated data only).
 *  - ab_nonce:  short-lived SIWE nonce.
 *  - ab_mode:   which workspace the user is viewing (not security sensitive; ownership is derived from the
 *               signed cookies above).
 */

const WALLET_COOKIE = "ab_wallet";
const DEMO_COOKIE = "ab_demo";
const NONCE_COOKIE = "ab_nonce";
const MODE_COOKIE = "ab_mode";

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function sign(payload: Record<string, unknown>): string {
  const body = b64(JSON.stringify(payload));
  const mac = crypto.createHmac("sha256", getSessionSecret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verify<T extends { exp: number }>(token: string | undefined): T | null {
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = crypto.createHmac("sha256", getSessionSecret()).update(body).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as T;
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

const cookieOpts = (maxAgeSec: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: maxAgeSec,
});

export async function issueNonce(): Promise<string> {
  const nonce = crypto.randomBytes(16).toString("hex");
  (await cookies()).set(NONCE_COOKIE, sign({ nonce, exp: Date.now() + 10 * 60_000 }), cookieOpts(600));
  return nonce;
}

export async function consumeNonce(): Promise<string | null> {
  const jar = await cookies();
  const p = verify<{ nonce: string; exp: number }>(jar.get(NONCE_COOKIE)?.value);
  jar.delete(NONCE_COOKIE);
  return p?.nonce ?? null;
}

export async function setWalletSession(address: string, chainId: number) {
  const jar = await cookies();
  jar.set(WALLET_COOKIE, sign({ address: address.toLowerCase(), chainId, exp: Date.now() + 7 * 86_400_000 }), cookieOpts(7 * 86_400));
  jar.set(MODE_COOKIE, "live", { ...cookieOpts(365 * 86_400), httpOnly: false });
}

export async function clearWalletSession() {
  (await cookies()).delete(WALLET_COOKIE);
}

export async function getWalletSession(): Promise<{ address: `0x${string}`; chainId: number } | null> {
  const p = verify<{ address: `0x${string}`; chainId: number; exp: number }>((await cookies()).get(WALLET_COOKIE)?.value);
  return p ? { address: p.address, chainId: p.chainId } : null;
}

export async function startDemoSession(): Promise<string> {
  const jar = await cookies();
  const existing = verify<{ sid: string; exp: number }>(jar.get(DEMO_COOKIE)?.value);
  const sid = existing?.sid ?? crypto.randomUUID();
  jar.set(DEMO_COOKIE, sign({ sid, exp: Date.now() + 30 * 86_400_000 }), cookieOpts(30 * 86_400));
  jar.set(MODE_COOKIE, "demo", { ...cookieOpts(365 * 86_400), httpOnly: false });
  return sid;
}

export async function getDemoSession(): Promise<string | null> {
  return verify<{ sid: string; exp: number }>((await cookies()).get(DEMO_COOKIE)?.value)?.sid ?? null;
}

export async function setMode(mode: WorkspaceMode) {
  (await cookies()).set(MODE_COOKIE, mode, { ...cookieOpts(365 * 86_400), httpOnly: false });
}

export async function getMode(): Promise<WorkspaceMode> {
  return (await cookies()).get(MODE_COOKIE)?.value === "demo" ? "demo" : "live";
}

export interface Principal {
  ownerId: string;
  mode: WorkspaceMode;
  wallet: `0x${string}` | null;
  demoId: string | null;
}

/** Resolve who is acting. Ownership is only ever derived from signed cookies — never from request bodies. */
export async function getPrincipal(): Promise<Principal | null> {
  const mode = await getMode();
  if (mode === "demo") {
    const sid = await getDemoSession();
    return sid ? { ownerId: `demo:${sid}`, mode, wallet: null, demoId: sid } : null;
  }
  const w = await getWalletSession();
  return w ? { ownerId: `wallet:${w.address}`, mode, wallet: w.address, demoId: null } : null;
}
