import { z } from "zod";
import { body, handler } from "@/lib/server/http";
import { getPrincipal, setMode, startDemoSession } from "@/lib/server/session";
import { seedDemo } from "@/lib/demo/seed";

const Input = z.object({ mode: z.enum(["live", "demo"]) });

/** Switch workspace. Entering demo creates (once) a private demo workspace seeded with simulated data. */
export const POST = handler(
  async ({ req }) => {
    const { mode } = await body(req, Input);
    if (mode === "demo") {
      await startDemoSession();
      const p = await getPrincipal();
      if (p) await seedDemo(p);
    } else {
      await setMode("live");
    }
    return { mode };
  },
  { auth: false },
);
