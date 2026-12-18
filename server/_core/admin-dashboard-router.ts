import { z } from "zod";
import express, {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { ENV } from "./env";
import { PLATFORM_ROLES } from "../../shared/const";
import { logger } from "./logger";
import { checkRateLimit } from "./rateLimiter";
import {
  getAdminCookie,
  verifySession,
  isAdminSessionRevoked,
  auditAdminAction,
  isIpAllowed,
  getClientIp,
  touchAdminSession,
} from "./yalla-admin-router";
import {
  getOnboardingIntelligence,
  getOnboardingTimelineForAnyId,
  getOnboardingResponsesForAnyId,
  getOnboardingStateForAnyId,
} from "../onboarding-service";
import {
  getUnifiedUsers,
  getUserStats,
  getUserDetail,
  toggleUserSuspension,
  updateUserRole,
  deleteUser,
  getRecentActivity,
  getMonthlyRegistrations,
  getSubscriptionData,
  getOrganizationData,
  getSecurityEvents,
} from "./admin-dashboard-store";
import {
  getUserTimeline,
  getUserAuthHistory,
  getEngagementMetrics,
  buildReport,
  reportToCsv,
  getOperationalAlerts,
  getLiveMetrics,
  type ReportType,
} from "./admin-insights-store";
import {
  getPlatformOverview,
  getTrafficMetrics,
  getRevenueMetrics,
  getAiJobMetrics,
  getEmailMetrics,
  getSecurityMetrics,
} from "./platform-monitor-store";
import { sanitizeString } from "./security";

const usersQuerySchema = z.object({
  search: z.string().optional(),
  status: z.string().optional(),
  role: z.string().optional(),
  source: z.enum(["local", "oauth"]).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  offset: z.number().int().min(0).optional(),
});

export type AdminSessionUser = { username: string; sessionId: string };

async function requireAdminSession(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = getAdminCookie(req);
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parsed = await verifySession(token);
  if (!parsed) {
    res.status(401).json({ error: "Session expired or invalid" });
    return;
  }

  if (isAdminSessionRevoked(parsed.sessionId)) {
    res.status(401).json({ error: "Session revoked or expired" });
    return;
  }

  // Check session is not revoked or expired
  try {
    const db = await getDb();
    if (db) {
      const sessionResult = await db.execute(sql`
                SELECT "isRevoked" FROM "yallaAdminSessions"
                WHERE id = ${parsed.sessionId} AND "expiresAt" > NOW()
                LIMIT 1
            `);
      const rows = sessionResult.rows as { isRevoked: number }[] | undefined;
      if (!rows || rows.length === 0 || rows[0]?.isRevoked) {
        res.status(401).json({ error: "Session revoked or expired" });
        return;
      }
    }
  } catch (error) {
    // Fail closed: if the authoritative session table cannot be consulted we
    // must not allow the request through on the strength of an in-memory
    // revocation cache that cannot see other replicas.
    logger.error({ error }, "Admin dashboard session DB check failed");
    res.status(503).json({ error: "Session verification unavailable" });
    return;
  }

  (req as Request & { adminSession?: AdminSessionUser }).adminSession = parsed;
  touchAdminSession(parsed.sessionId);
  next();
}

function corsHeaders(res: Response) {
  // Never combine a wildcard origin with credentials. Only echo the configured
  // app origin; if it is unset, omit the header (same-origin only).
  if (ENV.appUrl) {
    res.setHeader("Access-Control-Allow-Origin", ENV.appUrl);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, DELETE, OPTIONS"
  );
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

export function createAdminDashboardRouter(): Router {
  const router = Router();

  // Rate limiting: 30 requests / 1 min per IP (generous but abusive traffic is capped).
  router.use((req, res, next) => {
    const key = `admin-dashboard:${getClientIp(req)}`;
    checkRateLimit(key, 30, 60_000)
      .then(result => {
        res.setHeader("X-RateLimit-Limit", String(result.limit));
        res.setHeader("X-RateLimit-Remaining", String(result.remaining));
        res.setHeader("X-RateLimit-Reset", String(result.resetAt));
        if (!result.allowed) {
          const retryAfter = Math.max(
            1,
            result.resetAt - Math.floor(Date.now() / 1000)
          );
          res.setHeader("Retry-After", String(retryAfter));
          res
            .status(429)
            .json({ error: "Too many requests. Please retry shortly." });
          return;
        }
        next();
      })
      .catch(() => next());
  });

  // Body parsing for POST routes
  router.use(express.json({ limit: "2mb" }));

  // Request ID tracking
  router.use((req, res, next) => {
    const requestId = req.headers["x-request-id"] as string | undefined;
    req.headers["x-request-id"] =
      requestId ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    res.setHeader("X-Request-ID", req.headers["x-request-id"]);
    next();
  });

  // Request logging
  router.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      const duration = Date.now() - start;
      logger.info(
        {
          requestId: req.headers["x-request-id"],
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: duration,
          ip: getClientIp(req),
        },
        `[admin-dashboard] ${req.method} ${req.path} ${res.statusCode} ${duration}ms`
      );
    });
    next();
  });

  // Query param sanitization for GET routes
  router.use((req, _res, next) => {
    if (req.method === "GET") {
      for (const key of Object.keys(req.query)) {
        const val = req.query[key];
        if (typeof val === "string") {
          req.query[key] = sanitizeString(val, 200);
        } else if (Array.isArray(val)) {
          req.query[key] = val.map(v => sanitizeString(String(v), 200));
        }
      }
    }
    next();
  });

  router.use((req, res, next) => {
    corsHeaders(res);
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  // Same IP allowlist as the /api/yalla-admin router (shared founders policy)
  router.use((req, res, next) => {
    if (!isIpAllowed(getClientIp(req))) {
      res.status(403).json({ error: "Access denied from this IP address." });
      return;
    }
    next();
  });

  router.use((req, res, next) => void requireAdminSession(req, res, next));

  router.get("/users", async (req, res) => {
    try {
      const parseResult = usersQuerySchema.safeParse(req.query);
      if (!parseResult.success) {
        res.status(400).json({
          error: "Invalid query parameters",
          details: parseResult.error.flatten(),
        });
        return;
      }
      const { search, status, role, source, limit, offset } = parseResult.data;
      const result = await getUnifiedUsers({
        search,
        status,
        role,
        source,
        limit,
        offset,
      });
      res.json(result);
    } catch (error) {
      logger.error({ error }, "Failed to list users");
      res.status(500).json({ error: "Failed to list users" });
    }
  });

  router.get("/users/stats", async (_req, res) => {
    try {
      const stats = await getUserStats();
      res.json(stats);
    } catch (error) {
      logger.error({ error }, "Failed to get user stats");
      res.status(500).json({ error: "Failed to get user stats" });
    }
  });

  router.get("/users/registrations", async (req, res) => {
    try {
      const months = req.query.months ? Number(req.query.months) : 12;
      const data = await getMonthlyRegistrations(months);
      res.json(data);
    } catch (error) {
      logger.error({ error }, "Failed to get registration data");
      res.status(500).json({ error: "Failed to get registration data" });
    }
  });

  router.get("/users/:id", async (req, res) => {
    try {
      const userId = Number(req.params.id);
      if (Number.isNaN(userId)) {
        res.status(400).json({ error: "Invalid user ID" });
        return;
      }
      const user = await getUserDetail(userId);
      if (!user) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      res.json(user);
    } catch (error) {
      logger.error({ error }, "Failed to get user detail");
      res.status(500).json({ error: "Failed to get user detail" });
    }
  });

  router.post("/users/:id/suspend", async (req, res) => {
    try {
      const userId = Number(req.params.id);
      if (Number.isNaN(userId)) {
        res.status(400).json({ error: "Invalid user ID" });
        return;
      }
      const parsed = z
        .object({ suspend: z.boolean().optional() })
        .safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid request body" });
        return;
      }
      const suspend = parsed.data.suspend === true;
      const success = await toggleUserSuspension(userId, suspend);
      if (!success) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const session = (req as Request & { adminSession?: AdminSessionUser })
        .adminSession;
      await auditAdminAction(
        session?.sessionId ?? null,
        session?.username ?? "unknown",
        suspend ? "user.suspend" : "user.unsuspend",
        getClientIp(req),
        String(userId)
      );
      res.json({ success: true, status: suspend ? "suspended" : "active" });
    } catch (error) {
      logger.error({ error }, "Failed to toggle user suspension");
      res.status(500).json({ error: "Failed to toggle user suspension" });
    }
  });

  router.post("/users/:id/role", async (req, res) => {
    try {
      const userId = Number(req.params.id);
      if (Number.isNaN(userId)) {
        res.status(400).json({ error: "Invalid user ID" });
        return;
      }
      const rawRole = req.body?.role;
      if (!rawRole || typeof rawRole !== "string") {
        res.status(400).json({ error: "Role is required" });
        return;
      }
      const role = sanitizeString(rawRole, 64);
      if (!role || !(PLATFORM_ROLES as readonly string[]).includes(role)) {
        res.status(400).json({ error: "Role is invalid" });
        return;
      }
      const success = await updateUserRole(userId, role);
      if (!success) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const session = (req as Request & { adminSession?: AdminSessionUser })
        .adminSession;
      await auditAdminAction(
        session?.sessionId ?? null,
        session?.username ?? "unknown",
        "user.role_change",
        getClientIp(req),
        String(userId),
        { role }
      );
      res.json({ success: true, role });
    } catch (error) {
      logger.error({ error }, "Failed to update user role");
      res.status(500).json({ error: "Failed to update user role" });
    }
  });

  router.delete("/users/:id", async (req, res) => {
    try {
      const userId = Number(req.params.id);
      if (Number.isNaN(userId)) {
        res.status(400).json({ error: "Invalid user ID" });
        return;
      }
      const success = await deleteUser(userId);
      if (!success) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const session = (req as Request & { adminSession?: AdminSessionUser })
        .adminSession;
      await auditAdminAction(
        session?.sessionId ?? null,
        session?.username ?? "unknown",
        "user.delete",
        getClientIp(req),
        String(userId)
      );
      res.json({ success: true });
    } catch (error) {
      logger.error({ error }, "Failed to delete user");
      res.status(500).json({ error: "Failed to delete user" });
    }
  });

  router.get("/activity", async (req, res) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const events = await getRecentActivity(limit);
      res.json(events);
    } catch (error) {
      logger.error({ error }, "Failed to get recent activity");
      res.status(500).json({ error: "Failed to get recent activity" });
    }
  });

  router.get("/subscriptions", async (_req, res) => {
    try {
      const data = await getSubscriptionData();
      res.json(data);
    } catch (error) {
      logger.error({ error }, "Failed to get subscription data");
      res.status(500).json({ error: "Failed to get subscription data" });
    }
  });

  router.get("/organizations", async (_req, res) => {
    try {
      const data = await getOrganizationData();
      res.json(data);
    } catch (error) {
      logger.error({ error }, "Failed to get organization data");
      res.status(500).json({ error: "Failed to get organization data" });
    }
  });

  router.get("/security-events", async (req, res) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 200;
      const events = await getSecurityEvents(limit);
      res.json(events);
    } catch (error) {
      logger.error({ error }, "Failed to get security events");
      res.status(500).json({ error: "Failed to get security events" });
    }
  });

  // ── Platform monitoring ─────────────────────────────────────────────────
  // Founder-facing analytics over traffic, revenue, AI workload, email
  // deliverability and security posture.

  const monitorDays = (req: Request): number => {
    const raw = Number(req.query.days);
    return Number.isFinite(raw) && raw > 0 && raw <= 180 ? Math.floor(raw) : 30;
  };

  router.get("/platform/overview", async (req, res) => {
    try {
      res.json(await getPlatformOverview(monitorDays(req)));
    } catch (error) {
      logger.error({ error }, "Failed to get platform overview");
      res.status(500).json({ error: "Failed to get platform overview" });
    }
  });

  router.get("/platform/traffic", async (req, res) => {
    try {
      res.json(await getTrafficMetrics(monitorDays(req)));
    } catch (error) {
      logger.error({ error }, "Failed to get traffic metrics");
      res.status(500).json({ error: "Failed to get traffic metrics" });
    }
  });

  router.get("/platform/revenue", async (_req, res) => {
    try {
      res.json(await getRevenueMetrics());
    } catch (error) {
      logger.error({ error }, "Failed to get revenue metrics");
      res.status(500).json({ error: "Failed to get revenue metrics" });
    }
  });

  router.get("/platform/ai-jobs", async (_req, res) => {
    try {
      res.json(await getAiJobMetrics());
    } catch (error) {
      logger.error({ error }, "Failed to get AI job metrics");
      res.status(500).json({ error: "Failed to get AI job metrics" });
    }
  });

  router.get("/platform/email", async (_req, res) => {
    try {
      res.json(await getEmailMetrics());
    } catch (error) {
      logger.error({ error }, "Failed to get email metrics");
      res.status(500).json({ error: "Failed to get email metrics" });
    }
  });

  router.get("/platform/security", async (_req, res) => {
    try {
      res.json(await getSecurityMetrics());
    } catch (error) {
      logger.error({ error }, "Failed to get security metrics");
      res.status(500).json({ error: "Failed to get security metrics" });
    }
  });

  // Live AI agent-pool status from the in-process orchestrator (dynamic import
  // keeps the AI stack out of the cold-start path of this router).
  router.get("/platform/ai-pool", async (_req, res) => {
    try {
      const { getAgentPoolStatus } = await import("../ai/orchestrator");
      res.json(getAgentPoolStatus());
    } catch (error) {
      logger.warn({ error }, "AI pool status unavailable");
      res.json({ agents: [], stats: {}, capabilities: [] });
    }
  });

  // ── End-user monitoring, insights & reporting ────────────────────────────

  router.get("/users/:id/timeline", async (req, res) => {
    try {
      const userId = Number(req.params.id);
      if (Number.isNaN(userId)) {
        res.status(400).json({ error: "Invalid user ID" });
        return;
      }
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      res.json(await getUserTimeline(userId, limit));
    } catch (error) {
      logger.error({ error }, "Failed to get user timeline");
      res.status(500).json({ error: "Failed to get user timeline" });
    }
  });

  router.get("/users/:id/auth-history", async (req, res) => {
    try {
      const userId = Number(req.params.id);
      if (Number.isNaN(userId)) {
        res.status(400).json({ error: "Invalid user ID" });
        return;
      }
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      res.json(await getUserAuthHistory(userId, limit));
    } catch (error) {
      logger.error({ error }, "Failed to get user auth history");
      res.status(500).json({ error: "Failed to get user auth history" });
    }
  });

  router.get("/engagement", async (req, res) => {
    try {
      const days = req.query.days ? Number(req.query.days) : 30;
      res.json(
        await getEngagementMetrics(
          Number.isFinite(days) && days > 0 && days <= 365 ? days : 30
        )
      );
    } catch (error) {
      logger.error({ error }, "Failed to get engagement metrics");
      res.status(500).json({ error: "Failed to get engagement metrics" });
    }
  });

  // ── Onboarding intelligence (funnel + per-user timeline/responses) ────────
  router.get("/onboarding", async (req, res) => {
    try {
      const days = req.query.days ? Number(req.query.days) : 30;
      res.json(
        await getOnboardingIntelligence(
          Number.isFinite(days) && days > 0 && days <= 365 ? days : 30
        )
      );
    } catch (error) {
      logger.error({ error }, "Failed to get onboarding intelligence");
      res.status(500).json({ error: "Failed to get onboarding intelligence" });
    }
  });

  router.get("/onboarding/users/:id", async (req, res) => {
    try {
      const userId = Number(req.params.id);
      if (Number.isNaN(userId)) {
        res.status(400).json({ error: "Invalid user ID" });
        return;
      }
      const [state, responses, timeline] = await Promise.all([
        getOnboardingStateForAnyId(userId),
        getOnboardingResponsesForAnyId(userId),
        getOnboardingTimelineForAnyId(userId, 200),
      ]);
      res.json({ state, ...responses, timeline });
    } catch (error) {
      logger.error({ error }, "Failed to get user onboarding");
      res.status(500).json({ error: "Failed to get user onboarding" });
    }
  });

  const REPORT_TYPES: ReportType[] = [
    "growth",
    "engagement",
    "revenue",
    "security",
    "operations",
  ];

  router.get("/reports/:type", async (req, res) => {
    try {
      const type = req.params.type as ReportType;
      if (!REPORT_TYPES.includes(type)) {
        res.status(400).json({
          error: "Invalid report type",
          supported: REPORT_TYPES,
        });
        return;
      }
      const days = req.query.days ? Number(req.query.days) : 30;
      const report = await buildReport(
        type,
        Number.isFinite(days) && days > 0 && days <= 365 ? days : 30
      );
      if (req.query.format === "csv") {
        const csv = reportToCsv(report);
        const stamp = new Date().toISOString().slice(0, 10);
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${type}-report-${stamp}.csv"`
        );
        res.send(csv);
        return;
      }
      if (req.query.format === "pdf") {
        const pdfBytes = await (
          await import("./admin-insights-store")
        ).reportToPdf(report);
        const stamp = new Date().toISOString().slice(0, 10);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${type}-report-${stamp}.pdf"`
        );
        res.send(Buffer.from(pdfBytes));
        return;
      }
      res.json(report);
    } catch (error) {
      logger.error({ error }, "Failed to build report");
      res.status(500).json({ error: "Failed to build report" });
    }
  });

  router.get("/alerts", async (_req, res) => {
    try {
      res.json(await getOperationalAlerts());
    } catch (error) {
      logger.error({ error }, "Failed to get operational alerts");
      res.status(500).json({ error: "Failed to get operational alerts" });
    }
  });

  router.get("/live", async (_req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      res.json(await getLiveMetrics());
    } catch (error) {
      logger.error({ error }, "Failed to get live metrics");
      res.status(500).json({ error: "Failed to get live metrics" });
    }
  });

  // Trigger alert digest email to founders
  router.post("/alerts/digest", async (_req, res) => {
    try {
      const result = await (
        await import("./admin-insights-store")
      ).sendAlertDigest();
      res.json(result);
    } catch (error) {
      logger.error({ error }, "Failed to send alert digest");
      res.status(500).json({ error: "Failed to send alert digest" });
    }
  });

  return router;
}
