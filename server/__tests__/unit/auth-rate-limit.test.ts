/**
 * Regression tests for the strict authentication rate limiter.
 *
 * The tRPC httpBatchLink packs several procedures into one HTTP request, so a
 * naive full-path match lets an auth procedure ride inside a batch and escape
 * brute-force protection.
 */
import { describe, it, expect } from "vitest";
import {
  isAuthProcedureRequest,
  AUTH_PROCEDURES,
} from "../../_core/auth-rate-limit";

describe("isAuthProcedureRequest", () => {
  it("matches a plain auth procedure path", () => {
    expect(isAuthProcedureRequest("/api/trpc/localAuth.login")).toBe(true);
    expect(isAuthProcedureRequest("/api/trpc/localAuth.login?input=x")).toBe(
      true
    );
  });

  it("matches an auth procedure inside a tRPC batch", () => {
    expect(
      isAuthProcedureRequest(
        "/api/trpc/localAuth.login,localAuth.register?batch=1"
      )
    ).toBe(true);
    expect(
      isAuthProcedureRequest(
        "/api/trpc/compliance.matrix,localAuth.verifyTotp?batch=1"
      )
    ).toBe(true);
    expect(
      isAuthProcedureRequest("/api/trpc/localAuth.login,compliance.matrix")
    ).toBe(true);
  });

  it("does not match non-auth procedures or batches", () => {
    expect(isAuthProcedureRequest("/api/trpc/compliance.matrix")).toBe(false);
    expect(
      isAuthProcedureRequest("/api/trpc/compliance.matrix,vendor.list?batch=1")
    ).toBe(false);
  });

  it("covers TOTP and email-verification mutations", () => {
    for (const procedure of [
      "setup2fa",
      "confirm2fa",
      "disable2fa",
      "sendVerificationEmail",
      "verifyEmail",
    ]) {
      expect(AUTH_PROCEDURES.has(`localAuth.${procedure}`)).toBe(true);
    }
  });
});
