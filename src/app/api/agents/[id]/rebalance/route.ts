import { handler } from "@/lib/server/http";
import { getAgent, HttpError } from "@/lib/server/repo";
import { runRebalanceCheck } from "@/lib/engine/orchestrator";

export const maxDuration = 60;

export const POST = handler<{ id: string }>(async ({ principal, params }) => {
  const agent = await getAgent(principal, params.id);
  if (agent.status !== "active") throw new HttpError(409, "Agent is paused.");
  const { plan, proposal, message } = await runRebalanceCheck(principal, agent);
  return { plan, proposal, message };
});
