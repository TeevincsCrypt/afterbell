// TEST-ONLY mock of the Pyth Hermes endpoints AfterBell uses, so the live-mode E2E test has deterministic
// reference prices. Never used by the app outside the E2E harness.
import http from "node:http";
const PRICES = { NVDA: 180, MSFT: 500, GOOG: 250, AAPL: 230 };
const id = (s) => Buffer.from(s.padEnd(32, "_")).toString("hex");
http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    res.setHeader("content-type", "application/json");
    if (url.pathname === "/v2/price_feeds") {
      const q = url.searchParams.get("query");
      if (!PRICES[q]) return res.end("[]");
      return res.end(JSON.stringify([{ id: id(q), attributes: { symbol: `Equity.US.${q}/USD`, schedule: "America/New_York;O,O,O,O,O,O,O;" } }]));
    }
    if (url.pathname === "/v2/updates/price/latest") {
      const ids = url.searchParams.getAll("ids[]").map((x) => x.replace(/^0x/, ""));
      const parsed = Object.keys(PRICES)
        .filter((s) => ids.includes(id(s)))
        .map((s) => ({ id: id(s), price: { price: String(PRICES[s] * 1e5), conf: "1000", expo: -5, publish_time: Math.floor(Date.now() / 1000) - 5 }, ema_price: { price: String(PRICES[s] * 1e5), conf: "1000", expo: -5, publish_time: Math.floor(Date.now() / 1000) } }));
      return res.end(JSON.stringify({ parsed }));
    }
    res.statusCode = 404;
    res.end("{}");
  })
  .listen(4555, () => console.log("mock hermes on 4555"));
