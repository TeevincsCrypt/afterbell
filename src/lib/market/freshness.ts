import type { AssetQuote, FreshnessStatus, PricePoint } from "../types";

/**
 * Reference-price freshness rules. A reference price is only "executable" when the market is open and the
 * price is fresh. Outside market hours a tokenized stock may still trade on a DEX, but the last reference
 * price is a closing print — it is shown, labelled, and never treated as a current executable price.
 */
export const FRESH_SECONDS = 5 * 60;
export const AGING_SECONDS = 60 * 60;
export const CLOSED_MAX_SECONDS = 4 * 86_400; // a long weekend

export function assessFreshness(
  ref: PricePoint,
  session: AssetQuote["session"],
  now: number = Date.now(),
): AssetQuote["freshness"] {
  if (ref.price == null || !ref.timestamp) {
    return { status: "unavailable", ageSeconds: null, executable: false, detail: ref.error ?? "No reference price available." };
  }
  const age = Math.max(0, Math.round((now - Date.parse(ref.timestamp)) / 1000));
  let status: FreshnessStatus;
  let detail: string;
  if (session === "open") {
    if (age <= FRESH_SECONDS) [status, detail] = ["fresh", "Market open; reference price is current."];
    else if (age <= AGING_SECONDS) [status, detail] = ["aging", `Market open but price is ${fmtAge(age)} old.`];
    else [status, detail] = ["stale", `Market open but last reference price is ${fmtAge(age)} old.`];
  } else if (age <= CLOSED_MAX_SECONDS) {
    [status, detail] = ["market_closed", `Market closed; showing last reference print (${fmtAge(age)} ago). Not executable.`];
  } else {
    [status, detail] = ["stale", `Reference price is ${fmtAge(age)} old.`];
  }
  if (ref.origin === "simulated") return { status, ageSeconds: age, executable: false, detail: `Simulated demo data. ${detail}` };
  return { status, ageSeconds: age, executable: status === "fresh", detail };
}

export function fmtAge(sec: number): string {
  if (sec < 90) return `${sec}s`;
  if (sec < 5400) return `${Math.round(sec / 60)}m`;
  if (sec < 172_800) return `${Math.round(sec / 3600)}h`;
  return `${Math.round(sec / 86_400)}d`;
}

/** Is a price usable for building a proposal under the agent's max-data-age rule? */
export function usableForProposal(q: AssetQuote, maxDataAgeHours: number): { ok: boolean; reason: string } {
  if (q.reference.price == null) return { ok: false, reason: "no reference price" };
  const age = q.freshness.ageSeconds ?? Infinity;
  if (age > maxDataAgeHours * 3600) return { ok: false, reason: `price older than ${maxDataAgeHours}h limit` };
  return { ok: true, reason: q.freshness.executable ? "fresh" : "within data-age limit; estimate only" };
}
