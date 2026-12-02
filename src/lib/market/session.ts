/**
 * Market-session helpers. Parses Pyth's trading schedule format, e.g.
 *   "America/New_York;0930-1600,0930-1600,0930-1600,0930-1600,0930-1600,C,C;1126/C,1127/0930-1300"
 * (weekday sessions Monday..Sunday; then holiday overrides MMDD/<session>; "C" = closed, "O" = open 24h).
 */

export const DEFAULT_US_EQUITY_SCHEDULE =
  "America/New_York;0930-1600,0930-1600,0930-1600,0930-1600,0930-1600,C,C;";

function zonedParts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday);
  const hour = Number(parts.hour) % 24;
  return { weekday, mmdd: `${parts.month}${parts.day}`, hhmm: hour * 100 + Number(parts.minute) };
}

function inSession(session: string, hhmm: number): boolean {
  if (session === "C") return false;
  if (session === "O") return true;
  return session.split("&").some((range) => {
    const [a, b] = range.split("-").map(Number);
    return hhmm >= a && hhmm < b;
  });
}

export function isMarketOpen(schedule: string | undefined, at: Date = new Date()): boolean {
  const s = schedule || DEFAULT_US_EQUITY_SCHEDULE;
  const [tz, weekly, holidays] = s.split(";");
  const { weekday, mmdd, hhmm } = zonedParts(at, tz || "America/New_York");
  const override = (holidays ?? "")
    .split(",")
    .map((h) => h.split("/"))
    .find(([d]) => d === mmdd);
  if (override) return inSession(override[1], hhmm);
  const days = (weekly ?? "").split(",");
  return inSession(days[weekday] ?? "C", hhmm);
}
