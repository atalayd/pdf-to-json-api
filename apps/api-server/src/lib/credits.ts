import { eq, sql, and, gte, gt, isNull, or } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";

const RESERVE_CENTS = 50;

async function isOnFreePeriod(userId: string): Promise<boolean> {
  const [u] = await db
    .select({ freeUntil: usersTable.freeUntil })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  return !!u?.freeUntil && u.freeUntil.getTime() > Date.now();
}

export async function ensureCanExtract(
  userId: string,
): Promise<{ ok: true; balanceCents: number } | { ok: false; balanceCents: number }> {
  const [u] = await db
    .select({
      creditCents: usersTable.creditCents,
      freeUntil: usersTable.freeUntil,
    })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  const balance = u?.creditCents ?? 0;
  // Users on a granted free period can extract regardless of balance.
  const onFree = !!u?.freeUntil && u.freeUntil.getTime() > Date.now();
  if (onFree) return { ok: true, balanceCents: balance };
  if (balance < RESERVE_CENTS) return { ok: false, balanceCents: balance };
  return { ok: true, balanceCents: balance };
}

// Atomically deduct `costCents` only if balance is sufficient.
// Returns true on success, false if insufficient credits.
// When the user is on an admin-granted free period (freeUntil > now), the
// charge is skipped and `true` is returned without touching the balance.
export async function chargeCredits(
  userId: string,
  costCents: number,
): Promise<boolean> {
  if (costCents <= 0) return true;
  if (await isOnFreePeriod(userId)) return true;
  const result = await db
    .update(usersTable)
    .set({ creditCents: sql`${usersTable.creditCents} - ${costCents}` })
    .where(
      and(eq(usersTable.id, userId), gte(usersTable.creditCents, costCents)),
    )
    .returning({ id: usersTable.id });
  return result.length > 0;
}

export const MIN_RESERVE_CENTS = RESERVE_CENTS;
