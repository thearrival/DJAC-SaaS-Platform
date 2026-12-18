import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  deleteInteractionLogsBySubject,
  enforceInteractionRetention,
  getInteractionPrivacyStats,
  getAdminOverview,
  getAdminInteractionHeatmap,
  listAccessRequests,
  listActivityFeed,
  listAdminNotifications,
  listAdminVendorSummaries,
  listAssessmentSummaries,
  listConsultationSummaries,
  markAdminNotificationRead,
  respondToConsultationRequest,
  updateAccessRequestStatus,
  updateUserAccess,
  recordActivity,
} from "./control-center-store";
import { listUsersForAdmin } from "./db";
import { adminProcedure, requireMfa, router } from "./_core/trpc";
import { getConversionStats } from "./admin-store";
import {
  PROVENANCE_REGISTRY,
  getProvenance,
} from "../shared/regulatory-provenance";
import { and, desc, eq, or } from "drizzle-orm";
import { auditLogs } from "../drizzle/schema";
import { getDb } from "./db";

const limitSchema = z.object({
  limit: z.number().int().min(1).max(200).optional(),
});

const searchLimitSchema = z.object({
  search: z.string().optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

export const adminRouter = router({
  /**
   * Regulatory review queue — every citation that is not freshly verified.
   * Read-only: sign-off is a human action performed via the provenance script.
   */
  provenanceQueue: adminProcedure.query(() => {
    const now = Date.now();
    const rank: Record<string, number> = {
      stale: 0,
      pending_review: 1,
      unverified: 2,
    };
    return Object.entries(PROVENANCE_REGISTRY)
      .map(([code, entry]) => {
        const p = getProvenance(code, now);
        return {
          code,
          sourceTitle: p.sourceTitle ?? entry.sourceTitle ?? code,
          authority: p.authority ?? null,
          status: p.status,
          sourceUrl: p.sourceUrl ?? null,
          lastVerified: p.lastVerified ?? null,
          verifiedBy: p.verifiedBy ?? null,
          assignedReviewer: p.assignedReviewer ?? null,
          effectiveDate: p.effectiveDate ?? null,
        };
      })
      .filter(e => e.status !== "verified")
      .sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));
  }),

  overview: adminProcedure
    .input(searchLimitSchema.optional())
    .query(async () => {
      try {
        const result = await getAdminOverview();
        return result;
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch overview",
        });
      }
    }),

  interactionHeatmap: adminProcedure
    .input(
      z
        .object({
          windowDays: z.number().int().min(1).max(90).optional(),
          limit: z.number().int().min(100).max(5000).optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      try {
        return getAdminInteractionHeatmap(
          input?.windowDays ?? 14,
          input?.limit ?? 2000
        );
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch interaction heatmap",
        });
      }
    }),

  interactionPrivacyStats: adminProcedure
    .input(
      z
        .object({
          retentionDays: z.number().int().min(7).max(365).optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      try {
        return getInteractionPrivacyStats(input?.retentionDays ?? 90);
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch interaction privacy stats",
        });
      }
    }),

  enforceInteractionRetention: adminProcedure
    .input(
      z.object({
        retentionDays: z.number().int().min(7).max(365).default(90),
        dryRun: z.boolean().default(true),
      })
    )
    .mutation(({ ctx, input }) => {
      return enforceInteractionRetention(
        input.retentionDays,
        input.dryRun,
        ctx.user.id
      );
    }),

  deleteInteractionData: adminProcedure
    .use(requireMfa)
    .input(
      z
        .object({
          userId: z.number().int().positive().optional(),
          organizationId: z.number().int().positive().optional(),
        })
        .refine(value => Boolean(value.userId || value.organizationId), {
          message: "Provide userId or organizationId for deletion.",
        })
    )
    .mutation(({ ctx, input }) => {
      return deleteInteractionLogsBySubject({
        userId: input.userId,
        organizationId: input.organizationId,
        actorUserId: ctx.user.id,
      });
    }),

  users: adminProcedure
    .input(limitSchema.optional())
    .query(async ({ input }) => {
      try {
        return listUsersForAdmin(input?.limit ?? 100);
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch users",
        });
      }
    }),

  accessRequests: adminProcedure
    .input(limitSchema.optional())
    .query(async ({ input }) => {
      try {
        return listAccessRequests(input?.limit ?? 100);
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch access requests",
        });
      }
    }),

  consultations: adminProcedure
    .input(limitSchema.optional())
    .query(async ({ input }) => {
      try {
        return listConsultationSummaries(input?.limit ?? 100);
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch consultations",
        });
      }
    }),

  notifications: adminProcedure
    .input(limitSchema.optional())
    .query(async ({ input }) => {
      try {
        return listAdminNotifications(input?.limit ?? 50);
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch notifications",
        });
      }
    }),

  vendors: adminProcedure
    .input(limitSchema.optional())
    .query(async ({ input }) => {
      try {
        return listAdminVendorSummaries(input?.limit ?? 100);
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch vendors",
        });
      }
    }),

  assessments: adminProcedure
    .input(limitSchema.optional())
    .query(async ({ input }) => {
      try {
        return listAssessmentSummaries(input?.limit ?? 100);
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch assessments",
        });
      }
    }),

  activity: adminProcedure
    .input(limitSchema.optional())
    .query(async ({ input }) => {
      try {
        return listActivityFeed(input?.limit ?? 100);
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch activity",
        });
      }
    }),

  markNotificationRead: adminProcedure
    .input(z.object({ notificationId: z.number().int().positive() }))
    .mutation(({ input }) => {
      return markAdminNotificationRead(input.notificationId);
    }),

  updateAccessRequestStatus: adminProcedure
    .input(
      z.object({
        accessRequestId: z.number().int().positive(),
        status: z.enum(["new", "reviewing", "approved", "archived"]),
      })
    )
    .mutation(({ ctx, input }) => {
      return updateAccessRequestStatus({
        accessRequestId: input.accessRequestId,
        status: input.status,
        adminUserId: ctx.user.id,
      });
    }),

  respondConsultation: adminProcedure
    .input(
      z.object({
        consultationId: z.number().int().positive(),
        status: z.enum(["in_review", "responded", "closed"]),
        priority: z.enum(["low", "medium", "high"]).optional(),
        adminResponse: z.string().trim().min(10).max(5000),
      })
    )
    .mutation(({ ctx, input }) => {
      return respondToConsultationRequest({
        consultationId: input.consultationId,
        status: input.status,
        priority: input.priority,
        adminResponse: input.adminResponse,
        adminUserId: ctx.user.id,
      });
    }),

  updateUserAccess: adminProcedure
    .use(requireMfa)
    .input(
      z.object({
        userId: z.number().int().positive(),
        role: z.enum(["user", "admin"]).optional(),
        status: z.enum(["active", "invited", "suspended"]).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const updated = await updateUserAccess(input);

      if (updated) {
        await recordActivity({
          userId: ctx.user.id,
          actorType: "admin",
          action: "user_access_updated",
          entityType: "user",
          entityId: updated.id,
          metadata: {
            role: updated.role,
            status: updated.status,
          },
        });
      }

      return updated;
    }),

  /**
   * Read the persisted audit log (admin-only).
   * Queries the DB-backed `auditLogs` table (the same table written by the
   * audit logger) newest-first, with optional action/user filters.
   */
  auditLog: adminProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(500).default(100),
          action: z.string().optional(),
          userId: z.number().int().positive().optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      const limit = input?.limit ?? 100;
      const db = await getDb();
      if (!db) return [];

      try {
        const conditions = [];
        if (input?.action) conditions.push(eq(auditLogs.action, input.action));
        if (input?.userId) {
          conditions.push(
            or(
              eq(auditLogs.userId, input.userId),
              eq(auditLogs.localUserId, input.userId)
            )
          );
        }

        const rows = await db
          .select()
          .from(auditLogs)
          .where(conditions.length ? and(...conditions) : undefined)
          .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
          .limit(limit);

        return rows.map(r => {
          let payload: Record<string, unknown> = {};
          if (r.payload) {
            try {
              const parsed: unknown = JSON.parse(r.payload);
              payload =
                parsed && typeof parsed === "object"
                  ? (parsed as Record<string, unknown>)
                  : { value: parsed };
            } catch {
              payload = { value: r.payload };
            }
          }
          return {
            eventId: String(r.id),
            timestamp: r.createdAt.toISOString(),
            userId: r.userId ?? r.localUserId ?? null,
            action: r.action,
            targetId: r.entityId ?? r.targetEntity ?? null,
            payload,
          };
        });
      } catch {
        console.error("[admin.auditLog] Failed to read audit logs");
        return [];
      }
    }),

  conversionStats: adminProcedure
    .input(searchLimitSchema.optional())
    .query(async () => {
      try {
        return await getConversionStats();
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch conversion stats",
        });
      }
    }),
});
