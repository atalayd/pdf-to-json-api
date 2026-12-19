import { and, eq } from "drizzle-orm";
import { db, userFeatureFlagsTable } from "@workspace/db";

export interface FlagDef {
  name: string;
  description: string;
  defaultEnabled: boolean;
}

// Single source of truth for feature flags. Add new flags here, then
// admins can toggle them per user from the /admin panel. Defaults apply
// when no per-user override row exists.
export const FLAG_DEFS: readonly FlagDef[] = [
  {
    name: "bulk_upload",
    description: "Access to the /bulk batch-upload page.",
    defaultEnabled: true,
  },
  {
    name: "schema_inference",
    description: "Infer-from-PDF button on the saved schemas page.",
    defaultEnabled: true,
  },
  {
    name: "webhooks",
    description: "Webhook endpoints management page.",
    defaultEnabled: true,
  },
  {
    name: "reviewer_queue",
    description: "Human-in-the-loop reviewer queue page.",
    defaultEnabled: false,
  },
  {
    name: "premium_models",
    description: "Reserved for routing to premium extraction models.",
    defaultEnabled: false,
  },
] as const;

export const FLAG_NAMES = FLAG_DEFS.map((f) => f.name);

export function isKnownFlag(name: string): boolean {
  return FLAG_NAMES.includes(name);
}

export function flagDefault(name: string): boolean {
  return FLAG_DEFS.find((f) => f.name === name)?.defaultEnabled ?? false;
}

export async function getFlagsForUser(
  userId: string,
): Promise<Record<string, boolean>> {
  const overrides = await db
    .select()
    .from(userFeatureFlagsTable)
    .where(eq(userFeatureFlagsTable.userId, userId));
  const overrideMap = new Map(overrides.map((o) => [o.flagName, o.enabled]));
  const out: Record<string, boolean> = {};
  for (const def of FLAG_DEFS) {
    out[def.name] = overrideMap.has(def.name)
      ? (overrideMap.get(def.name) as boolean)
      : def.defaultEnabled;
  }
  return out;
}

export async function setFlagOverride(
  userId: string,
  name: string,
  enabled: boolean | null,
): Promise<void> {
  if (enabled === null) {
    await db
      .delete(userFeatureFlagsTable)
      .where(
        and(
          eq(userFeatureFlagsTable.userId, userId),
          eq(userFeatureFlagsTable.flagName, name),
        ),
      );
    return;
  }
  await db
    .insert(userFeatureFlagsTable)
    .values({ userId, flagName: name, enabled })
    .onConflictDoUpdate({
      target: [userFeatureFlagsTable.userId, userFeatureFlagsTable.flagName],
      set: { enabled, updatedAt: new Date() },
    });
}
