// Reviewer-role middleware for the review queue.
//
// With Clerk on, reviewers are signed-in users whose email is listed in
// REVIEWER_EMAIL_ALLOWLIST (comma-separated). In demo mode the single local
// user is the reviewer.

import { clerkClient } from "@clerk/express";
import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { DEMO_USER, clerkUserId, isDemoAuth, parseEmailList, requireAuth } from "./auth";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      reviewerEmail?: string;
    }
  }
}

export const parseReviewerAllowlist = parseEmailList;

const ALLOWLIST = parseEmailList(process.env["REVIEWER_EMAIL_ALLOWLIST"]);

export function isReviewerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return ALLOWLIST.has(email.trim().toLowerCase());
}

export async function requireReviewer(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (isDemoAuth()) {
    await requireAuth(req, res, () => {
      req.reviewerEmail = DEMO_USER.email;
      next();
    });
    return;
  }

  const userId = clerkUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  // An empty allowlist means nobody reviews. Never grant access by default.
  if (ALLOWLIST.size === 0) {
    res.status(403).json({ error: "Reviewer access is not configured on this server" });
    return;
  }

  // Match against every email on the account, not just the primary one:
  // reviewers often sign in with a personal address and are listed by a
  // work address.
  let allEmails: string[] = [];
  try {
    const u = await clerkClient.users.getUser(userId);
    allEmails = (u.emailAddresses ?? [])
      .map((e) => e?.emailAddress)
      .filter((e): e is string => typeof e === "string" && e.length > 0);
  } catch {
    res.status(403).json({ error: "Reviewer access required" });
    return;
  }

  const matchedEmail = allEmails.find((e) => isReviewerEmail(e));
  if (!matchedEmail) {
    res.status(403).json({ error: "Reviewer access required" });
    return;
  }

  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (!existing) {
    await db.insert(usersTable).values({ id: userId, email: matchedEmail }).onConflictDoNothing();
  }

  req.userId = userId;
  // The address that matched goes into the audit trail.
  req.reviewerEmail = matchedEmail;
  next();
}
