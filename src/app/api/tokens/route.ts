import { handler } from "@/lib/server/http";
import { resolveTokens } from "@/lib/market/service";
import { HttpError } from "@/lib/server/repo";

export const dynamic = "force-dynamic";

/** Resolve verified token contracts for symbols on a chain (never guessed; see market/service.ts). */
export const GET = handler(
  async ({ req }) => {
    const url = new URL(req.url);
    const chainId = Number(url.searchParams.get("chainId"));
    const symbols = (url.searchParams.get("symbols") ?? "").split(",").filter((s) => /^[A-Z.]{1,8}$/.test(s)).slice(0, 30);
    if (!chainId) throw new HttpError(400, "chainId required");
    return { tokens: await resolveTokens(symbols, chainId) };
  },
  { auth: false },
);
