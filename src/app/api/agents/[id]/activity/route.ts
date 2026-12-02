import { handler } from "@/lib/server/http";
import { getAgent } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import type { ApprovalRecord, AuditEvent, TransactionRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = handler<{ id: string }>(async ({ principal, params }) => {
  const agent = await getAgent(principal, params.id);
  const store = getStore();
  const f = { ownerId: principal.ownerId, agentId: agent.id };
  const [events, approvals, transactions] = await Promise.all([
    store.list<AuditEvent>("audit_logs", f, 300),
    store.list<ApprovalRecord>("approval_records", f, 100),
    store.list<TransactionRecord>("transaction_records", f, 100),
  ]);
  return { events, approvals, transactions };
});
