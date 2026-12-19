ALTER TABLE "extractions" ALTER COLUMN "schema_json" SET DATA TYPE json USING "schema_json"::json;--> statement-breakpoint
ALTER TABLE "extractions" ALTER COLUMN "result_json" SET DATA TYPE json USING "result_json"::json;--> statement-breakpoint
ALTER TABLE "extractions" ALTER COLUMN "corrected_data" SET DATA TYPE json USING "corrected_data"::json;
