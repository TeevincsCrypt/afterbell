import { handler } from "@/lib/server/http";
import { issueNonce } from "@/lib/server/session";

export const POST = handler(async () => ({ nonce: await issueNonce() }), { auth: false });
