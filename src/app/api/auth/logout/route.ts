import { handler } from "@/lib/server/http";
import { clearWalletSession } from "@/lib/server/session";

export const POST = handler(async () => {
  await clearWalletSession();
  return { ok: true };
}, { auth: false });
