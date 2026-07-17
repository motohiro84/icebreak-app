CREATE TYPE "public"."user_role" AS ENUM('admin', 'operator', 'member');--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "role" "user_role" DEFAULT 'member' NOT NULL;--> statement-breakpoint
UPDATE "users" SET "role" = CASE WHEN "is_admin" THEN 'admin'::"user_role" ELSE 'member'::"user_role" END;
