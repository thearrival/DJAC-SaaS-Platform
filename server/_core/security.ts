import { Request } from "express";
import { isIP } from "node:net";
import { ENV } from "./env";

/** Strip potentially dangerous characters from user-supplied strings. */
export function sanitizeString(input: string, maxLen = 500): string {
  return input
    .replace(/[<>"'`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

interface SecurityHeaderOptions {
  pathname: string;
  isHttps: boolean;
}

const NO_INDEX_PATH_PREFIXES = [
  "/api/",
  "/dashboard",
  "/vendor-assessment",
  "/vendor-risk",
  "/market-entry",
  "/client-workspace",
  "/admin-control-center",
  "/operations",
  "/laws",
  "/compliance-tracker",
  "/report-center",
  "/billing",
  "/compliance-calendar",
  "/onboarding-wizard",
  "/saas-metrics",
  "/heatmap",
  "/notifications",
  "/company/dashboard",
  "/superadmin/dashboard",
  "/pro-intelligence",
  "/account-settings",
  "/team-members",
  "/org-settings",
  "/invite-accept",
  "/audit-log",
  "/compliance-scorecard",
  "/api-keys",
  "/gap-tracker",
  "/assessment-history",
  "/vendor/",
  "/remediation-planner",
  "/risk-register",
  "/policy-manager",
  "/incident-register",
  "/audit-schedule",
  "/vendor-compliance",
  "/compliance-reports",
  "/continuous-compliance",
  "/evidence-locker",
  "/dsr-tracker",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
];

function normalizePath(pathname: string): string {
  const [withoutQuery] = pathname.split(/[?#]/, 1);
  const normalized = withoutQuery.trim().toLowerCase();
  return normalized || "/";
}

function shouldNoIndex(pathname: string): boolean {
  const normalized = normalizePath(pathname);
  return NO_INDEX_PATH_PREFIXES.some(
    prefix => normalized === prefix || normalized.startsWith(prefix)
  );
}

function shouldDisableCaching(pathname: string): boolean {
  const normalized = normalizePath(pathname);
  return normalized.startsWith("/api/") || shouldNoIndex(normalized);
}

const INLINE_SCRIPT_HASHES = [
  "'sha256-qiqD4vBMysKIzUZl2pD2jryTmAbhwVth63kZAnORI7s='",
  "'sha256-391XYfEnDSqlTOd+XaKhSPajGm5N1BPIdHLhIJdDqUM='",
  "'sha256-b8HHhxgpPQOBt+YfV7Dng67nVx5OD/mMCc1ccB3kgZc='",
  "'sha256-K9Pxi9uJDKUL7vdKcTh14CF2I8fIvfQiH0BoH/Hec6U='",
  "'sha256-3HOZD86+Qs+PZBFyeafbkeALcAvCkuCxNeWP0DMM80k='",
  "'sha256-heHsSBUc7Mr6ujsEWjdZV98dzbMROELWzxjHF2Xo6cc='",
];

const FORGE_HOST = "https://forge.butterfly-effect.dev";

function buildCsp(isProduction: boolean): string[] {
  const parts = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    `connect-src 'self' wss: https://api.stripe.com https://js.stripe.com https://sentry.io https://*.sentry.io https://*.supabase.co wss://*.supabase.co https://fonts.googleapis.com ${FORGE_HOST}`,
    "frame-src https://js.stripe.com https://hooks.stripe.com",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "report-uri /api/csp-report",
  ];

  if (isProduction) {
    parts.push(
      `script-src 'self' https://js.stripe.com ${FORGE_HOST} ${INLINE_SCRIPT_HASHES.join(" ")}`
    );
    parts.push("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
    parts.push("upgrade-insecure-requests");
  } else {
    parts.push(
      `script-src 'self' 'unsafe-inline' https://js.stripe.com ${FORGE_HOST}`
    );
    parts.push("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
  }

  return parts;
}

export function getSecurityHeadersForRequest({
  pathname,
  isHttps,
}: SecurityHeaderOptions): Record<string, string> {
  const normalized = normalizePath(pathname);
  const isProduction = ENV.isProduction;
  const cspParts = buildCsp(isProduction);

  // Report-Only CSP uses a relaxed policy to detect violations without blocking.
  const roCspParts = buildCsp(false).map(p =>
    p.startsWith("report-uri") ? "report-uri /api/csp-report?ro=1" : p
  );

  const headers: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=(), browsing-topics=(), usb=(), midi=(), sync-xhr=(), magnetometer=(), gyroscope=(), serial=(), fullscreen=(self)",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Origin-Agent-Cluster": "?1",
    // Omitting Timing-Allow-Origin is the correct way to block cross-origin
    // pages from reading Resource Timing data (header absent = no access).
    // Do NOT set it to "'none'" — that is a malformed value that browsers
    // may handle inconsistently.
    "Content-Security-Policy": cspParts.join("; "),
    "Content-Security-Policy-Report-Only": roCspParts.join("; "),
  };

  if (shouldNoIndex(normalized)) {
    headers["X-Robots-Tag"] = "noindex, nofollow, noarchive, nosnippet";
  }

  if (shouldDisableCaching(normalized)) {
    headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private";
    headers.Pragma = "no-cache";
    headers.Expires = "0";
  }

  if (isHttps) {
    headers["Strict-Transport-Security"] =
      "max-age=63072000; includeSubDomains; preload";
  }

  return headers;
}

export function parseCspReport(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object") return {};
  const report = (body as Record<string, unknown>)["csp-report"];
  if (!report || typeof report !== "object") return {};
  return report as Record<string, unknown>;
}

/**
 * Resolves the real client IP from a request, respecting Cloudflare, nginx
 * reverse-proxy, and direct connections in order of trustworthiness.
 *
 * Security note: always take the LAST value from X-Forwarded-For (set by the
 * trusted proxy) rather than the first (injectable by the client).
 */
function pickValidIp(
  headerValue: string | string[] | undefined,
  takeLast: boolean
): string | null {
  const raw = Array.isArray(headerValue) ? headerValue.join(",") : headerValue;
  if (!raw) return null;
  const parts = raw
    .split(",")
    .map(p => p.trim())
    .filter(Boolean);
  const ordered = takeLast ? [...parts].reverse() : parts;
  for (const part of ordered) {
    const cleaned = part.replace(/^\[|\]$/g, "").split("%")[0];
    if (isIP(cleaned)) return cleaned;
  }
  return null;
}

export function getClientIp(req: Request): string {
  // Allow deployments that terminate TLS directly (no trusted proxy) to opt out
  // of trusting forwarding headers, preventing client-side IP spoofing.
  // Defaults to trusting headers for the managed Vercel/Cloudflare deployment.
  if (process.env.TRUST_PROXY_HEADERS !== "false") {
    const cf = pickValidIp(req.headers["cf-connecting-ip"], false);
    if (cf) return cf;

    const real = pickValidIp(req.headers["x-real-ip"], false);
    if (real) return real;

    // Always prefer the LAST X-Forwarded-For entry (appended by the trusted
    // proxy) rather than the first (injectable by the client).
    const forwarded = pickValidIp(req.headers["x-forwarded-for"], true);
    if (forwarded) return forwarded;
  }

  const socketIp = (req.ip || req.socket?.remoteAddress || "").replace(
    /^::ffff:/,
    ""
  );
  return isIP(socketIp) ? socketIp : "unknown";
}
