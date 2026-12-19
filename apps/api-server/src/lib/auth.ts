import { getAuth, clerkClient } from "@clerk/express";
import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { runtimeMode } from "./runtime";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

// Without Clerk keys every request acts as this one local user, who is also
// the reviewer and the admin. Made-up credit so the demo never runs dry.
export const DEMO_USER = {
  id: "user_demo",
  email: "demo@example.com",
  name: "Demo user",
  creditCents: 5000,
} as const;

let demoUserReady = false;

async function ensureDemoUser(): Promise<void> {
  if (demoUserReady) return;
  await db.insert(usersTable).values(DEMO_USER).onConflictDoNothing();
  demoUserReady = true;
}

export function isDemoAuth(): boolean {
  return runtimeMode().auth === "demo";
}

export function clerkUserId(req: Request): string | null {
  const auth = getAuth(req);
  return (auth?.sessionClaims?.["userId"] as string | undefined) || auth?.userId || null;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (isDemoAuth()) {
    await ensureDemoUser();
    req.userId = DEMO_USER.id;
    next();
    return;
  }

  const userId = clerkUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  // Mirror the Clerk user into our local users table on first sight.
  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);

  if (!existing) {
    let email: string | null = null;
    let name: string | null = null;
    try {
      const u = await clerkClient.users.getUser(userId);
      email = u.primaryEmailAddress?.emailAddress ?? null;
      name = [u.firstName, u.lastName].filter(Boolean).join(" ") || null;
    } catch {
      // The row is still created; email and name stay empty.
    }
    await db.insert(usersTable).values({ id: userId, email, name }).onConflictDoNothing();
  }

  req.userId = userId;
  next();
}

// Comma-separated list of emails from the environment, normalised.
export function parseEmailList(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length > 0),
  );
}
