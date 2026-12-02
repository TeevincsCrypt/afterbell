import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));

describe("session tokens", () => {
  it("rejects tampered or expired tokens", async () => {
    const { sign, verify } = await import("../server/session");
    const t = sign({ address: "0xabc", exp: Date.now() + 60_000 });
    expect(verify<{ address: string; exp: number }>(t)?.address).toBe("0xabc");
    const [body, mac] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ address: "0xevil", exp: Date.now() + 60_000 })).toString("base64url");
    expect(verify(`${forged}.${mac}`)).toBeNull();
    expect(verify(`${body}.${mac.slice(0, -2)}xx`)).toBeNull();
    expect(verify(sign({ exp: Date.now() - 1 }))).toBeNull();
  });
});
