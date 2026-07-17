ALTER TABLE "answers" ADD CONSTRAINT "answers_question_id_uq" UNIQUE("question_id","id");--> statement-breakpoint
ALTER TABLE "who_said_guesses" ADD CONSTRAINT "who_said_answer_same_question_fk" FOREIGN KEY ("question_id","target_answer_id") REFERENCES "public"."answers"("question_id","id") ON DELETE no action ON UPDATE no action;
