import { z } from "zod";
import { CATALOG_BY_SYMBOL } from "./config/assets";

/** Input validation shared by the wizard (client) and the API (server). */

export const RiskConfigSchema = z
  .object({
    maxAssetAllocationPct: z.number().min(5).max(100),
    maxSectorExposurePct: z.number().min(10).max(100),
    maxDrawdownPct: z.number().min(1).max(100),
    maxTradeUsd: z.number().min(1).max(10_000_000),
    maxDailyUsd: z.number().min(1).max(50_000_000),
    maxDataAgeHours: z.number().min(1).max(168),
    driftThresholdPct: z.number().min(1).max(50),
    autoPropose: z.boolean(),
    requireHumanApproval: z.literal(true),
  })
  .refine((r) => r.maxDailyUsd >= r.maxTradeUsd, { message: "Daily limit must be at least the max trade amount", path: ["maxDailyUsd"] });

export const CreateAgentSchema = z
  .object({
    name: z.string().trim().min(3).max(60),
    avatar: z.string().max(20),
    description: z.string().trim().max(400).default(""),
    objective: z.string().trim().min(10).max(600),
    mandate: z.object({
      type: z.enum(["long_term_growth", "technology", "ai_semis", "diversified_large_cap", "custom"]),
      universe: z
        .array(z.string())
        .min(1)
        .max(20)
        .refine((u) => u.every((s) => CATALOG_BY_SYMBOL[s]), "Unknown asset in universe"),
      notes: z.string().max(600).default(""),
    }),
    treasury: z.object({
      chainId: z.number().int(),
      initialFundingUsd: z.number().min(0).max(100_000_000),
      targetAllocations: z.record(z.string(), z.number().min(0).max(100)),
    }),
    risk: RiskConfigSchema,
  })
  .superRefine((v, ctx) => {
    const entries = Object.entries(v.treasury.targetAllocations).filter(([, w]) => w > 0);
    const sum = entries.reduce((a, [, w]) => a + w, 0);
    if (Math.abs(sum - 100) > 0.01) ctx.addIssue({ code: "custom", path: ["treasury", "targetAllocations"], message: `Target weights must sum to 100% (currently ${sum.toFixed(1)}%)` });
    for (const [s, w] of entries) {
      if (!v.mandate.universe.includes(s)) ctx.addIssue({ code: "custom", path: ["treasury", "targetAllocations"], message: `${s} is not in the mandate universe` });
      if (w > v.risk.maxAssetAllocationPct) ctx.addIssue({ code: "custom", path: ["treasury", "targetAllocations"], message: `${s} target ${w}% exceeds the ${v.risk.maxAssetAllocationPct}% per-asset limit` });
    }
  });

export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;

export const TxHash = z.string().regex(/^0x[0-9a-fA-F]{64}$/) as unknown as z.ZodType<`0x${string}`>;
