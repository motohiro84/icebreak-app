ALTER TABLE "questions" ADD COLUMN "duration_seconds" integer;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "deadline_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_duration_seconds_check" CHECK ("questions"."duration_seconds" is null or "questions"."duration_seconds" between 30 and 3600);