import "server-only";
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { getPrincipal, type Principal } from "./session";
import { HttpError } from "./repo";

type Ctx<P> = { params: Promise<P> };

/** Wraps a route handler: resolves the verified principal, validates input, and maps errors to JSON. */
export function handler<P = Record<string, string>>(
  fn: (args: { req: Request; principal: Principal; params: P }) => Promise<unknown>,
  opts: { auth?: boolean } = { auth: true },
) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      const principal = await getPrincipal();
      if (opts.auth !== false && !principal) {
        return NextResponse.json({ error: "Not signed in. Connect and verify your wallet, or open the demo." }, { status: 401 });
      }
      // Serverless hosts without Supabase keep the file store in per-instance /tmp. Re-seed the demo workspace
      // if this instance has never seen it, so a demo session never lands on an empty workspace.
      if (principal?.mode === "demo") {
        const { seedDemo } = await import("../demo/seed");
        await seedDemo(principal);
      }
      const params = ctx?.params ? await ctx.params : ({} as P);
      const out = await fn({ req, principal: principal!, params });
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof ZodError) return NextResponse.json({ error: "Invalid input", issues: e.issues }, { status: 400 });
      console.error("[afterbell] route error", e);
      return NextResponse.json({ error: (e as Error).message || "Internal error" }, { status: 500 });
    }
  };
}

export async function body<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new HttpError(400, "Body must be JSON");
  }
  return schema.parse(json);
}

export function requireLive(p: Principal): asserts p is Principal & { wallet: `0x${string}` } {
  if (p.mode !== "live" || !p.wallet) throw new HttpError(403, "This action requires a verified wallet in the live workspace.");
}
