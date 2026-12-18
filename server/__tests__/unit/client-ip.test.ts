/**
 * Regression tests for the client-IP resolver (rate-limit keying).
 */
import { describe, it, expect, afterEach } from "vitest";
import type { Request } from "express";
import { getClientIp } from "../../_core/security";

function req(
  headers: Record<string, string>,
  remoteAddress = "9.9.9.9"
): Request {
  return {
    headers,
    ip: remoteAddress,
    socket: { remoteAddress },
  } as unknown as Request;
}

describe("getClientIp", () => {
  const previous = process.env.TRUST_PROXY_HEADERS;
  afterEach(() => {
    if (previous === undefined) delete process.env.TRUST_PROXY_HEADERS;
    else process.env.TRUST_PROXY_HEADERS = previous;
  });

  it("prefers cf-connecting-ip", () => {
    expect(getClientIp(req({ "cf-connecting-ip": "1.2.3.4" }))).toBe("1.2.3.4");
  });

  it("uses the LAST valid x-forwarded-for entry", () => {
    expect(
      getClientIp(req({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }))
    ).toBe("203.0.113.9");
  });

  it("ignores invalid header values and falls through", () => {
    expect(
      getClientIp(
        req({ "cf-connecting-ip": "not-an-ip", "x-real-ip": "198.51.100.5" })
      )
    ).toBe("198.51.100.5");
  });

  it("ignores forwarding headers when TRUST_PROXY_HEADERS=false", () => {
    process.env.TRUST_PROXY_HEADERS = "false";
    expect(
      getClientIp(
        req(
          { "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" },
          "203.0.113.7"
        )
      )
    ).toBe("203.0.113.7");
  });

  it("falls back to the socket address when no valid headers exist", () => {
    expect(getClientIp(req({}, "203.0.113.8"))).toBe("203.0.113.8");
  });
});
