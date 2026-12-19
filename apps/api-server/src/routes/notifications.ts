import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, notificationsTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

router.get("/notifications", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const rawLimit = Number(req.query["limit"] ?? 25);
  const limit = Math.max(
    1,
    Math.min(100, Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 25),
  );

  const rows = await db
    .select()
    .from(notificationsTable)
    .where(eq(notificationsTable.userId, userId))
    .orderBy(desc(notificationsTable.createdAt))
    .limit(limit);

  res.json(
    rows.map((n) => ({
      id: n.id,
      kind: n.kind,
      title: n.title,
      message: n.message,
      creditCents: n.creditCents ?? null,
      amountCents: n.amountCents ?? null,
      createdAt: n.createdAt.toISOString(),
      readAt: n.readAt ? n.readAt.toISOString() : null,
    })),
  );
});

router.post(
  "/notifications/:id/read",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const rawId = req.params["id"];
    const id = typeof rawId === "string" ? rawId : Array.isArray(rawId) ? rawId[0] : undefined;
    if (!id) {
      res.status(400).json({ error: "id required" });
      return;
    }
    await db
      .update(notificationsTable)
      .set({ readAt: sql`now()` })
      .where(
        and(
          eq(notificationsTable.id, id),
          eq(notificationsTable.userId, userId),
        ),
      );
    res.status(204).end();
  },
);

export default router;
