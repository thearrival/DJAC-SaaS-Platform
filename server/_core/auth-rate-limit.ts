/**
 * Pure helpers for the strict authentication rate limiter.
 *
 * Kept in a side-effect-free module so it can be unit tested without importing
 * the server entrypoint (which starts listeners and schedulers on load).
 */

/** tRPC procedure names that constitute sensitive auth actions. */
export const AUTH_PROCEDURES = new Set([
  "localAuth.login",
  "localAuth.register",
  "localAuth.requestPasswordReset",
  "localAuth.resetPassword",
  "localAuth.sendOtp",
  "localAuth.verifyOtp",
  "localAuth.verifyTotp",
  "localAuth.setup2fa",
  "localAuth.confirm2fa",
  "localAuth.disable2fa",
  "localAuth.sendVerificationEmail",
  "localAuth.verifyEmail",
  "localAuth.changePassword",
]);

/**
 * Returns true when a tRPC request path contains at least one sensitive auth
 * procedure.
 *
 * tRPC's `httpBatchLink` sends multiple procedures in a single request as
 * `/api/trpc/localAuth.login,localAuth.register?batch=1`. Matching the whole
 * path as one string would let an attacker smuggle an auth procedure inside a
 * batch and skip the strict brute-force limit, so every comma-separated
 * segment is checked.
 */
export function isAuthProcedureRequest(pathname: string): boolean {
  const procedures = pathname
    .replace(/^\/api\/trpc\//, "")
    .split("?")[0]
    .split(",")
    .map(p => p.trim());
  return procedures.some(p => AUTH_PROCEDURES.has(p));
}
