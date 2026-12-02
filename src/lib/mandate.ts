import { keccak256, toBytes } from "viem";
import type { Mandate, RiskConfig } from "./types";

/** Deterministic JSON (sorted keys) so the same configuration always produces the same hash. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function hashJson(value: unknown): `0x${string}` {
  return keccak256(toBytes(canonicalJson(value)));
}

/** The mandate hash recorded in AgentRegistry: commits to objective, mandate, targets and risk limits. */
export function mandateHash(input: {
  name: string;
  objective: string;
  mandate: Mandate;
  targetAllocations: Record<string, number>;
  risk: RiskConfig;
}): `0x${string}` {
  return hashJson({ v: 1, ...input });
}

export function idToBytes32(id: string): `0x${string}` {
  return keccak256(toBytes(`afterbell:${id}`));
}
