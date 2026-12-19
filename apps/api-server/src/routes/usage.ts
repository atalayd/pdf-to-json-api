import { Router, type IRouter } from "express";
import { and, eq, gte, sql } from "drizzle-orm";
import { db, extractionsTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

router.get("/usage/summary", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const startOfMonth = new Date();
  startOfMonth.setUTCDate(1);
  startOfMonth.setUTCHours(0, 0, 0, 0);

  const [agg] = await db
    .select({
      totalCalls: sql<number>`coalesce(count(*),0)::int`,
      // A call counts only when the caller got data that passed (or had no
      // schema to pass) or a reviewer approved a correction. Items waiting
      // for a reviewer, rejected items and items returned still failing the
      // schema are not successes, even though the model run itself finished.
      successCalls: sql<number>`coalesce(sum(case when ${extractionsTable.status} = 'success' and (${extractionsTable.reviewStatus} = 'approved' or (${extractionsTable.reviewStatus} is null and ${extractionsTable.schemaValid} is not false)) then 1 else 0 end), 0)::int`,
      totalSpendCents: sql<number>`coalesce(sum(${extractionsTable.costCents}), 0)::int`,
      // Averages leave out rejected calls (a wrong file type, a file the
      // demo model does not know), which are logged with 0 pages and 0 ms.
      avgLatencyMs: sql<number>`coalesce(avg(case when ${extractionsTable.status} = 'success' then ${extractionsTable.latencyMs} end), 0)::int`,
      avgPagesPerDoc: sql<number>`coalesce(avg(case when ${extractionsTable.status} = 'success' then ${extractionsTable.pages} end), 0)::float`,
    })
    .from(extractionsTable)
    .where(eq(extractionsTable.userId, userId));

  const [monthAgg] = await db
    .select({
      callsThisMonth: sql<number>`coalesce(count(*),0)::int`,
    })
    .from(extractionsTable)
    .where(
      and(
        eq(extractionsTable.userId, userId),
        gte(extractionsTable.createdAt, startOfMonth),
      ),
    );

  const totalCalls = agg?.totalCalls ?? 0;
  const successCalls = agg?.successCalls ?? 0;
  const successRate = totalCalls > 0 ? successCalls / totalCalls : 1;

  res.json({
    totalCalls,
    callsThisMonth: monthAgg?.callsThisMonth ?? 0,
    successRate,
    totalSpendCents: agg?.totalSpendCents ?? 0,
    avgLatencyMs: agg?.avgLatencyMs ?? 0,
    avgPagesPerDoc: agg?.avgPagesPerDoc ?? 0,
  });
});

router.get("/usage/daily", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - 29);
  since.setUTCHours(0, 0, 0, 0);

  const rows = await db
    .select({
      day: sql<string>`to_char(date_trunc('day', ${extractionsTable.createdAt}), 'YYYY-MM-DD')`,
      calls: sql<number>`count(*)::int`,
      successCalls: sql<number>`sum(case when ${extractionsTable.status} = 'success' then 1 else 0 end)::int`,
      errorCalls: sql<number>`sum(case when ${extractionsTable.status} = 'error' then 1 else 0 end)::int`,
      spendCents: sql<number>`coalesce(sum(${extractionsTable.costCents}), 0)::int`,
    })
    .from(extractionsTable)
    .where(
      and(
        eq(extractionsTable.userId, userId),
        gte(extractionsTable.createdAt, since),
      ),
    )
    .groupBy(sql`date_trunc('day', ${extractionsTable.createdAt})`)
    .orderBy(sql`date_trunc('day', ${extractionsTable.createdAt})`);

  // Fill missing days with zeros
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out: Array<{
    date: string;
    calls: number;
    successCalls: number;
    errorCalls: number;
    spendCents: number;
  }> = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date(since);
    d.setUTCDate(since.getUTCDate() + i);
    const key = d.toISOString().slice(0, 10);
    const r = byDay.get(key);
    out.push({
      date: key,
      calls: r?.calls ?? 0,
      successCalls: r?.successCalls ?? 0,
      errorCalls: r?.errorCalls ?? 0,
      spendCents: r?.spendCents ?? 0,
    });
  }
  res.json(out);
});

export default router;
