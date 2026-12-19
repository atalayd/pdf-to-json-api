import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { isDemoAuth, parseEmailList, requireAuth } from "./auth";

// Admins come from ADMIN_EMAILS (comma-separated). There is no built-in
// default: an empty list means nobody is an admin. In demo mode the single
// local user is the admin.
export function isAdminEmail(email: string | null | undefined): boolean {
  if (isDemoAuth()) return true;
  if (!email) return false;
  return parseEmailList(process.env["ADMIN_EMAILS"]).has(email.trim().toLowerCase());
}

export interface AdminRequest extends Request {
  adminEmail?: string;
}

export async function requireAdmin(
  req: AdminRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await requireAuth(req, res, async (err?: unknown) => {
    if (err) return next(err);
    if (!req.userId) return;
    const [u] = await db
      .select({ email: usersTable.email })
      .from(usersTable)
      .where(eq(usersTable.id, req.userId))
      .limit(1);
    if (!isAdminEmail(u?.email)) {
      res.status(403).json({ error: "Admin access required" });
      return;
    }
    req.adminEmail = u?.email ?? undefined;
    next();
  });
}
