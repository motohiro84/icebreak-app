import { sql } from "drizzle-orm";
import {
  boolean, check, foreignKey, index, integer, jsonb, pgEnum, pgTable,
  primaryKey, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

export const roomStatus = pgEnum("room_status", ["draft", "open", "closed"]);
export const gameType = pgEnum("game_type", ["choice2", "who_said", "liar", "work"]);
export const questionPhase = pgEnum("question_phase", [
  "draft", "answering", "collecting_answers", "guessing", "authoring", "voting", "closed", "revealed", "cancelled",
]);
export const participationStatus = pgEnum("participation_status", ["pending", "submitted", "excluded"]);
export const disclosureLevel = pgEnum("disclosure_level", ["軽い", "普通", "深い"]);
export const userRole = pgEnum("user_role", ["admin", "operator", "member"]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  displayName: text("display_name").notNull().unique(),
  loginNameNormalized: text("login_name_normalized").notNull().unique(),
  role: userRole("role").default("member").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  ...timestamps,
});

export const rooms = pgTable("rooms", {
  id: uuid("id").defaultRandom().primaryKey(),
  title: text("title").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  hostUserId: uuid("host_user_id").notNull().references(() => users.id),
  status: roomStatus("status").default("draft").notNull(),
  passphrase: text("passphrase"),
  openedAt: timestamp("opened_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: uuid("deleted_by").references(() => users.id),
  version: integer("version").default(1).notNull(),
  ...timestamps,
}, (t) => [index("rooms_status_expires_idx").on(t.status, t.expiresAt)]);

export const roomMembers = pgTable("room_members", {
  roomId: uuid("room_id").notNull().references(() => rooms.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.roomId, t.userId] }), index("room_members_room_idx").on(t.roomId)]);

export const teams = pgTable("teams", {
  id: uuid("id").defaultRandom().primaryKey(),
  roomId: uuid("room_id").notNull().references(() => rooms.id),
  name: text("name").notNull(),
  ...timestamps,
});

export const teamMembers = pgTable("team_members", {
  roomId: uuid("room_id").notNull().references(() => rooms.id),
  teamId: uuid("team_id").notNull().references(() => teams.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.teamId, t.userId] }), unique("team_members_room_user_uq").on(t.roomId, t.userId)]);

export const topics = pgTable("topics", {
  id: uuid("id").defaultRandom().primaryKey(),
  type: gameType("type").notNull(),
  text: text("text").notNull(),
  choiceA: text("choice_a"),
  choiceB: text("choice_b"),
  category: text("category").notNull(),
  disclosureLevel: disclosureLevel("disclosure_level").default("軽い").notNull(),
  isPreset: boolean("is_preset").default(false).notNull(),
  isHidden: boolean("is_hidden").default(false).notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  ...timestamps,
}, (t) => [unique("topics_natural_uq").on(t.type, t.text)]);

export const questions = pgTable("questions", {
  id: uuid("id").defaultRandom().primaryKey(),
  roomId: uuid("room_id").notNull().references(() => rooms.id),
  topicId: uuid("topic_id").references(() => topics.id),
  gameType: gameType("game_type").notNull(),
  phase: questionPhase("phase").default("draft").notNull(),
  targetUserId: uuid("target_user_id").references(() => users.id),
  promptSnapshot: text("prompt_snapshot").notNull(),
  optionsSnapshot: jsonb("options_snapshot").$type<{ a: string; b: string } | null>(),
  queueOrder: integer("queue_order"),
  durationSeconds: integer("duration_seconds"),
  deadlineAt: timestamp("deadline_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelledBy: uuid("cancelled_by").references(() => users.id),
  cancelReason: text("cancel_reason"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  version: integer("version").default(1).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  answerClosedAt: timestamp("answer_closed_at", { withTimezone: true }),
  revealedAt: timestamp("revealed_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [
  index("questions_room_phase_idx").on(t.roomId, t.phase),
  uniqueIndex("questions_one_active_per_room_uq").on(t.roomId).where(sql`${t.phase} in ('answering','collecting_answers','guessing','authoring','voting','closed') and ${t.deletedAt} is null`),
  check("questions_duration_seconds_check", sql`${t.durationSeconds} is null or ${t.durationSeconds} between 30 and 3600`),
]);

export const questionParticipants = pgTable("question_participants", {
  questionId: uuid("question_id").notNull().references(() => questions.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  canAnswer: boolean("can_answer").default(false).notNull(),
  canGuess: boolean("can_guess").default(false).notNull(),
  canVote: boolean("can_vote").default(false).notNull(),
  canView: boolean("can_view").default(true).notNull(),
  participationStatus: participationStatus("participation_status").default("pending").notNull(),
  joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.questionId, t.userId] })]);

export const answers = pgTable("answers", {
  id: uuid("id").defaultRandom().primaryKey(),
  questionId: uuid("question_id").notNull().references(() => questions.id),
  userId: uuid("user_id").references(() => users.id),
  teamId: uuid("team_id").references(() => teams.id),
  content: jsonb("content").$type<{ choice?: "a" | "b"; text?: string }>().notNull(),
  updatedBy: uuid("updated_by").notNull().references(() => users.id),
  version: integer("version").default(1).notNull(),
  ...timestamps,
}, (t) => [
  index("answers_question_idx").on(t.questionId),
  unique("answers_question_id_uq").on(t.questionId, t.id),
  uniqueIndex("answers_question_user_uq").on(t.questionId, t.userId).where(sql`${t.userId} is not null`),
  uniqueIndex("answers_question_team_uq").on(t.questionId, t.teamId).where(sql`${t.teamId} is not null`),
  check("answers_owner_xor", sql`(${t.userId} is null) <> (${t.teamId} is null)`),
]);

export const questionTeamMembers = pgTable("question_team_members", {
  questionId: uuid("question_id").notNull().references(() => questions.id),
  teamId: uuid("team_id").notNull().references(() => teams.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.questionId, t.userId] })]);

export const whoSaidGuesses = pgTable("who_said_guesses", {
  questionId: uuid("question_id").notNull().references(() => questions.id),
  voterUserId: uuid("voter_user_id").notNull().references(() => users.id),
  targetAnswerId: uuid("target_answer_id").notNull().references(() => answers.id),
  guessedUserId: uuid("guessed_user_id").notNull().references(() => users.id),
  ...timestamps,
}, (t) => [
  primaryKey({ columns: [t.questionId, t.voterUserId, t.targetAnswerId] }),
  unique("who_said_one_to_one_uq").on(t.questionId, t.voterUserId, t.guessedUserId),
  foreignKey({ columns: [t.questionId, t.targetAnswerId], foreignColumns: [answers.questionId, answers.id], name: "who_said_answer_same_question_fk" }),
]);

export const liarStatements = pgTable("liar_statements", {
  id: uuid("id").defaultRandom().primaryKey(),
  questionId: uuid("question_id").notNull().references(() => questions.id),
  authorUserId: uuid("author_user_id").notNull().references(() => users.id),
  displayOrder: integer("display_order"),
  content: text("content").notNull(),
  isLie: boolean("is_lie").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [unique("liar_statements_question_id_uq").on(t.questionId, t.id)]);

export const liarVotes = pgTable("liar_votes", {
  questionId: uuid("question_id").notNull().references(() => questions.id),
  voterUserId: uuid("voter_user_id").notNull().references(() => users.id),
  statementId: uuid("statement_id").notNull().references(() => liarStatements.id),
  ...timestamps,
}, (t) => [
  primaryKey({ columns: [t.questionId, t.voterUserId] }),
  foreignKey({ columns: [t.questionId, t.statementId], foreignColumns: [liarStatements.questionId, liarStatements.id], name: "liar_vote_statement_same_question_fk" }),
]);

export const roomEvents = pgTable("room_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  roomId: uuid("room_id").notNull().references(() => rooms.id),
  questionId: uuid("question_id").references(() => questions.id),
  eventType: text("event_type").notNull(),
  actorUserId: uuid("actor_user_id").notNull().references(() => users.id),
  payloadJson: jsonb("payload_json"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type Question = typeof questions.$inferSelect;
