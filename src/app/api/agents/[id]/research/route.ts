import { z } from "zod";
import { body, handler } from "@/lib/server/http";
import { getAgent, HttpError } from "@/lib/server/repo";
import { getStore } from "@/lib/server/store";
import { runResearch } from "@/lib/engine/orchestrator";
import type { ResearchReport } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = handler<{ id: string }>(async ({ principal, params }) => {
  const agent = await getAgent(principal, params.id);
  return { reports: await getStore().list<ResearchReport>("research_reports", { ownerId: principal.ownerId, agentId: agent.id }, 50) };
});

const Input = z.object({ focus: z.string().trim().max(300).optional() });

export const POST = handler<{ id: string }>(async ({ req, principal, params }) => {
  const agent = await getAgent(principal, params.id);
  if (agent.status !== "active") throw new HttpError(409, "Agent is paused.");
  const { focus } = await body(req, Input);
  return { report: await runResearch(principal, agent, focus || undefined) };
});
