import { handler } from "@/lib/server/http";
import { HttpError } from "@/lib/server/repo";
import { resetDemo } from "@/lib/demo/seed";

export const POST = handler(async ({ principal }) => {
  if (principal.mode !== "demo") throw new HttpError(400, "Reset is only available in the demo workspace.");
  await resetDemo(principal);
  return { ok: true };
});
