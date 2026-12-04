CREATE TYPE "public"."file_role" AS ENUM('original', 'output');--> statement-breakpoint
CREATE TYPE "public"."file_status" AS ENUM('pending_upload', 'uploaded', 'rejected', 'expired');--> statement-breakpoint
CREATE TYPE "public"."item_status" AS ENUM('queued', 'processing', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('queued', 'processing', 'completed', 'completed_with_errors', 'failed');--> statement-breakpoint
CREATE TABLE "files" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"role" "file_role" NOT NULL,
	"status" "file_status" NOT NULL,
	"source_file_id" text,
	"object_key" text NOT NULL,
	"original_name" text NOT NULL,
	"declared_type" text,
	"detected_format" text,
	"size_bytes" bigint,
	"width" integer,
	"height" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uploaded_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "files_object_key_key" UNIQUE("object_key"),
	CONSTRAINT "files_size_bytes_check" CHECK ("files"."size_bytes" >= 0),
	CONSTRAINT "files_width_check" CHECK ("files"."width" > 0),
	CONSTRAINT "files_height_check" CHECK ("files"."height" > 0),
	CONSTRAINT "files_role_source_check" CHECK (("files"."role" = 'output') = ("files"."source_file_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "job_items" (
	"id" text PRIMARY KEY NOT NULL,
	"job_id" text NOT NULL,
	"input_file_id" text NOT NULL,
	"output_file_id" text,
	"output_object_key" text NOT NULL,
	"status" "item_status" DEFAULT 'queued' NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"enqueue_round" integer DEFAULT 0 NOT NULL,
	"lease_expires_at" timestamp with time zone,
	"error_code" text,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"enqueued_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "job_items_output_file_id_key" UNIQUE("output_file_id"),
	CONSTRAINT "job_items_output_object_key_key" UNIQUE("output_object_key"),
	CONSTRAINT "job_items_job_input_key" UNIQUE("job_id","input_file_id"),
	CONSTRAINT "job_items_attempt_check" CHECK ("job_items"."attempt" >= 0),
	CONSTRAINT "job_items_enqueue_round_check" CHECK ("job_items"."enqueue_round" >= 0),
	CONSTRAINT "job_items_lease_check" CHECK ("job_items"."status" <> 'processing' OR "job_items"."lease_expires_at" IS NOT NULL),
	CONSTRAINT "job_items_error_check" CHECK ("job_items"."status" <> 'failed' OR "job_items"."error_code" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"operation" text NOT NULL,
	"options" jsonb NOT NULL,
	"status" "job_status" DEFAULT 'queued' NOT NULL,
	"total_items" integer NOT NULL,
	"succeeded_items" integer DEFAULT 0 NOT NULL,
	"failed_items" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "jobs_owner_idempotency_key" UNIQUE("owner_id","idempotency_key"),
	CONSTRAINT "jobs_total_items_check" CHECK ("jobs"."total_items" > 0),
	CONSTRAINT "jobs_succeeded_items_check" CHECK ("jobs"."succeeded_items" >= 0),
	CONSTRAINT "jobs_failed_items_check" CHECK ("jobs"."failed_items" >= 0),
	CONSTRAINT "jobs_counts_check" CHECK ("jobs"."succeeded_items" + "jobs"."failed_items" <= "jobs"."total_items")
);
--> statement-breakpoint
CREATE TABLE "task_attempts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"job_item_id" text NOT NULL,
	"attempt" integer NOT NULL,
	"delivery_count" integer NOT NULL,
	"outcome" text NOT NULL,
	"error_code" text,
	"queue_wait_ms" integer,
	"duration_ms" integer,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "task_attempts_outcome_check" CHECK (outcome IN ('succeeded', 'retryable_error', 'permanent_error', 'duplicate_ignored', 'lease_busy', 'stale_result'))
);
--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_source_file_id_files_id_fk" FOREIGN KEY ("source_file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_items" ADD CONSTRAINT "job_items_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_items" ADD CONSTRAINT "job_items_input_file_id_files_id_fk" FOREIGN KEY ("input_file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_items" ADD CONSTRAINT "job_items_output_file_id_files_id_fk" FOREIGN KEY ("output_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_job_item_id_job_items_id_fk" FOREIGN KEY ("job_item_id") REFERENCES "public"."job_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "files_owner_created_idx" ON "files" USING btree ("owner_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "files_expires_idx" ON "files" USING btree ("expires_at") WHERE "files"."status" <> 'expired';--> statement-breakpoint
CREATE INDEX "job_items_job_idx" ON "job_items" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "job_items_open_idx" ON "job_items" USING btree ("status","lease_expires_at") WHERE "job_items"."status" IN ('queued', 'processing');--> statement-breakpoint
CREATE INDEX "jobs_expires_idx" ON "jobs" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "task_attempts_item_idx" ON "task_attempts" USING btree ("job_item_id");