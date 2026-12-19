import { db, adminAuditLogTable } from "@workspace/db";
import { newId } from "./apiKey";

export interface AuditEvent {
  actorUserId: string;
  actorEmail?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  payload?: Record<string, unknown> | null;
}

export async function recordAdminAction(evt: AuditEvent): Promise<void> {
  await db.insert(adminAuditLogTable).values({
    id: newId("aud"),
    actorUserId: evt.actorUserId,
    actorEmail: evt.actorEmail ?? null,
    action: evt.action,
    targetType: evt.targetType ?? null,
    targetId: evt.targetId ?? null,
    payload: evt.payload ?? null,
  });
}
