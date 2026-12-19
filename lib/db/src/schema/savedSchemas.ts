import {
  pgTable,
  text,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const savedSchemasTable = pgTable(
  "saved_schemas",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    schemaJson: jsonb("schema_json").notNull(),
    isFavorite: boolean("is_favorite").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    userIdx: index("saved_schemas_user_idx").on(t.userId),
    userNameUnique: uniqueIndex("saved_schemas_user_name_unique").on(
      t.userId,
      t.name,
    ),
  }),
);

export type SavedSchema = typeof savedSchemasTable.$inferSelect;
