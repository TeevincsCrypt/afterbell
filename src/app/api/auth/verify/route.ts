import { z } from "zod";
import { parseSiweMessage } from "viem/siwe";
import { body, handler } from "@/lib/server/http";
import { consumeNonce, setWalletSession } from "@/lib/server/session";
import { verifyWalletSignature } from "@/lib/server/verify";
import { getStore } from "@/lib/server/store";
import { HttpError } from "@/lib/server/repo";

const Input = z.object({ message: z.string().min(10).max(2000), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) });

/** Sign-In With Ethereum (EIP-4361). The wallet address is only trusted after signature verification. */
export const POST = handler(
  async ({ req }) => {
    const { message, signature } = await body(req, Input);
    const nonce = await consumeNonce();
    if (!nonce) throw new HttpError(401, "Sign-in nonce expired. Try again.");
    const m = parseSiweMessage(message);
    if (!m.address || !m.chainId || m.nonce !== nonce) throw new HttpError(401, "Invalid or replayed sign-in message.");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (m.domain !== host) throw new HttpError(401, "Sign-in message domain mismatch.");
    if (m.expirationTime && m.expirationTime.getTime() < Date.now()) throw new HttpError(401, "Sign-in message expired.");
    if (m.issuedAt && Math.abs(m.issuedAt.getTime() - Date.now()) > 10 * 60_000) throw new HttpError(401, "Sign-in message is too old.");
    const ok = await verifyWalletSignature(m.address, message, signature as `0x${string}`, m.chainId);
    if (!ok) throw new HttpError(401, "Signature verification failed.");
    await setWalletSession(m.address, m.chainId);
    await getStore().upsertWalletProfile(m.address.toLowerCase(), m.chainId);
    return { address: m.address.toLowerCase(), chainId: m.chainId };
  },
  { auth: false },
);
