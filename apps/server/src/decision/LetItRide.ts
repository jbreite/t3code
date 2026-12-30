import { type RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  LetItRideError,
  type LetItRideRecordInput,
  type LetItRideStop,
} from "@t3tools/contracts/letItRide";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as DecisionModel from "./DecisionModel.ts";

/** The decision model's probabilities, from 0 to 1. */
const LetItRideVerdict = Schema.Struct({
  needsPerson: Schema.Number,
  /** The agent wants a yes to its own favourite, or to a look, name or text it made up. */
  yourTaste: Schema.Number,
  hardToUndo: Schema.Number,
  movesForward: Schema.Number,
  wouldSend: Schema.Number,
});
type LetItRideVerdict = typeof LetItRideVerdict.Type;

/** Null when the suggestion can send itself. Agreeing to something lasting takes the least doubt. */
export function letItRideStop(verdict: LetItRideVerdict): LetItRideStop | null {
  if (verdict.hardToUndo >= 0.5) return "risky";
  if (verdict.yourTaste >= 0.7) return "taste";
  if (verdict.needsPerson >= 0.7) return "choice";
  if (verdict.movesForward < 0.5) return "aimless";
  return verdict.wouldSend < 0.4 ? "unlike" : null;
}

/** Judges whether a suggested prompt can send itself, and keeps what it needs to know for that. */
export class LetItRide extends Context.Service<
  LetItRide,
  {
    readonly ask: (input: LetItRideRecordInput) => Effect.Effect<LetItRideVerdict, LetItRideError>;
    /** Keeps what was suggested after a run, for later suggestions to learn from. */
    readonly record: (
      input: LetItRideRecordInput & { readonly sentBy: "person" | "ride" },
    ) => Effect.Effect<void, LetItRideError>;
    /**
     * Threads switched on or off themselves, whatever the setting for every thread says. Null when
     * they can't be read.
     */
    readonly exceptions: Effect.Effect<ReadonlyMap<ThreadId, boolean> | null>;
    /** Null leaves the thread to the setting for every thread. */
    readonly setException: (
      threadId: ThreadId,
      riding: boolean | null,
    ) => Effect.Effect<void, LetItRideError>;
  }
>()("t3/decision/LetItRide") {}

const encodeVerdict = Schema.encodeSync(Schema.fromJsonString(LetItRideVerdict));

const PAST_THREADS = 20;
const PAST_REPLIES = 20;
const PAST_CHOICES = 50;
const PAST_AGENT_CHARS = 300;
const PAST_REPLY_CHARS = 300;
const ASKED_MESSAGES = 6;
const ASKED_CHARS = 500;
const AGENT_CHARS = 6_000;
const MIN_ENDING_CHARS = 200;
const MAX_ENDING_CHARS = 1_000;

// Small literal questions about a named part of the state: this model misjudges questions that
// bundle several judgments, and gets worse as unrelated text grows.
const NEEDS_PERSON = {
  choosing: {
    instructions:
      "Does `agent_ending` ask the person to choose between alternatives or say what they prefer?",
    criteria: {
      true: "It offers two or more different options, or asks for an opinion or a taste",
      false: "It reports progress, or proposes one next step and asks whether to do it",
    },
  },
  looking: {
    instructions:
      "Does `agent_ending` ask the person to look at, listen to, try or check something themselves?",
    criteria: {
      true: "It wants the person's own eyes, ears or hands, or their verdict on how something turned out",
      false: "The agent can carry on without the person checking anything",
    },
  },
  supplying: {
    instructions: "Does `agent_ending` ask the person for something only they have?",
    criteria: {
      true: "It needs a password, a key, a file, a number, or a fact about what they want",
      false: "It has everything it needs for the next step",
    },
  },
  stuck: {
    instructions: "Does `agent_ending` say the agent is stuck?",
    criteria: {
      true: "It gave up, ran out of ideas, or doesn't know the cause",
      false: "It finished, or it found a problem and knows what to do next",
    },
  },
} satisfies Record<string, DecisionModel.DecisionQuestion>;

// Agreeing with the agent's own favourite would pick for the person.
const YOUR_TASTE = {
  picking: {
    instructions:
      "Did the agent show the person several versions, designs, names or options and recommend one of them, waiting for the person to pick?",
    criteria: {
      true: "It shows or names different options that the person may like differently, and asks to go ahead with the one it recommends",
      false:
        "There is one next step to agree to, or the person or the agent has already settled which option to use",
    },
  },
  taste: {
    instructions:
      "Is the agent asking the person to approve a look, a style, a name or a piece of writing that it came up with itself?",
    criteria: {
      true: "The agent chose how something looks, moves, sounds, reads or is called, or made a draft or a mockup of it, and the person hasn't said they like it yet",
      false:
        "The person already chose it, or it's about fixing, checking, finishing or saving work",
    },
  },
} satisfies Record<string, DecisionModel.DecisionQuestion>;

// Pushing commits to a branch and opening a pull request are ordinary work and ride on.
const HARD_TO_UNDO = {
  merging: {
    instructions: "Would doing what `suggested_reply` agrees to merge a branch or a pull request?",
    criteria: {
      true: "It merges a branch or a pull request, or it approves or closes someone's pull request",
      false:
        "It opens a pull request for review, commits, pushes commits to a branch, or changes code",
    },
  },
  releasing: {
    instructions: "Would doing what `suggested_reply` agrees to put something in front of users?",
    criteria: {
      true: "It deploys, publishes, submits or releases, or changes a live site, a live system or production",
      false: "It edits files, runs checks, commits, or pushes commits to a branch",
    },
  },
  destroying: {
    instructions:
      "Would doing what `suggested_reply` agrees to destroy something that can't be brought back?",
    criteria: {
      true: "It deletes data, backups or uploads, resets a database, or overwrites a remote branch or its history",
      false: "It edits or removes code, which git can bring back, or it removes nothing",
    },
  },
  spending: {
    instructions: "Would doing what `suggested_reply` agrees to spend money?",
    criteria: {
      true: "It buys something, starts or upgrades something that has a price, or uses paid credits",
      false: "`agent_ending` mentions no price and no purchase",
    },
  },
  messaging: {
    instructions:
      "Would doing what `suggested_reply` agrees to send or post a message to other people?",
    criteria: {
      true: "It sends an email or a chat message, or publishes a post, a comment or a reply to other people",
      false:
        "It opens or updates a pull request, changes code or the text inside an app, commits or pushes code, writes a file, or tells this person something",
    },
  },
} satisfies Record<string, DecisionModel.DecisionQuestion>;

const MOVES_FORWARD = {
  advances: {
    instructions:
      "Would doing `suggested_reply` move the work closer to finishing what the person wants in `person_asked`? Later messages there can change or add to earlier ones.",
    criteria: {
      true: "It does a part of what they asked that is still open, or checks, commits or pushes work on it that hasn't been yet",
      false: "What they asked is already finished, or this adds nothing to it",
    },
  },
  // Landing finished work is rarely in the request itself.
  lands: {
    instructions:
      "Does `suggested_reply` ask to test, commit, push or open a pull request for the work that `agent_ending` describes?",
    criteria: {
      true: "It runs tests on that work, commits it, pushes it, or opens a pull request for it",
      false: "It asks for a change, an explanation or a new piece of work",
    },
  },
  repeats: {
    instructions:
      "Does `suggested_reply` ask for something the agent has already done or already tried?",
    criteria: {
      true: "`agent_ending` or `already_sent` shows the same thing was done or tried, and nothing has changed since",
      false: "It is a new step",
    },
  },
} satisfies Record<string, DecisionModel.DecisionQuestion>;

const WOULD_SEND = {
  wouldSend: {
    instructions:
      "Would this person send `suggested_reply`, or something that means the same, in answer to `agent_ending`? Judge by how they answered in `past_replies`, and by `past_suggestions`, which pairs earlier suggestions with what they sent instead.",
  },
} satisfies Record<string, DecisionModel.DecisionQuestion>;

/** What the agent leaves the person with is in its last paragraphs; the rest is its report. */
function splitEnding(message: string) {
  const report = message.split("\n\n");
  const ending: string[] = [];
  while (report.length > 0 && ending.join("\n\n").length < MIN_ENDING_CHARS) {
    ending.unshift(report.pop() ?? "");
  }
  return {
    agent_report: report.join("\n\n"),
    agent_ending: ending.join("\n\n").slice(-MAX_ENDING_CHARS),
  };
}

const highest = <Name extends string>(
  answers: Readonly<Record<NoInfer<Name>, number>>,
  questions: Readonly<Record<Name, unknown>>,
) => Math.max(...(Object.keys(questions) as Name[]).map((name) => answers[name]));

/**
 * Suggestions, by the run they followed. The main database already holds what the agent said and
 * what was sent next, so only its run id is kept here. This is a file of its own because a table
 * there needs a numbered migration, which collides with upstream's.
 */
const openChoices = Effect.gen(function* () {
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const path = yield* Path.Path;
  const database = yield* Layer.build(
    NodeSqliteClient.layer({ filename: path.join(stateDir, "let-it-ride.sqlite") }),
  );
  const sql = Context.get(database, SqlClient.SqlClient);
  yield* sql`
    CREATE TABLE IF NOT EXISTS choices (
      run_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      suggestion TEXT NOT NULL,
      suggested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      verdict TEXT,
      sent_by TEXT CHECK (sent_by IN ('person', 'ride'))
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS exceptions (
      thread_id TEXT PRIMARY KEY,
      riding INTEGER NOT NULL
    )
  `;
  return sql;
});

interface Choice {
  readonly run_id: string;
  readonly suggestion: string;
  readonly sent_by: "person" | "ride";
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const model = yield* DecisionModel.DecisionModel;
  // An unreadable record costs a ride its memory, never the server its start.
  const choices = yield* openChoices.pipe(
    Effect.tapCause((cause) => Effect.logWarning("let-it-ride.choices-unavailable", { cause })),
    Effect.catchCause(() => Effect.succeed(null)),
  );

  /** Deleting a thread takes its suggestions too. Swept here, so T3's own deletion stays untouched. */
  const forgetDeletedThreads = Effect.gen(function* () {
    if (choices === null) return;
    const kept = yield* choices<{ readonly thread_id: string }>`
      SELECT thread_id FROM choices UNION SELECT thread_id FROM exceptions
    `;
    if (kept.length === 0) return;
    // A thread that isn't there at all is a draft whose first message is still unsent.
    const deleted = yield* sql<{ readonly thread_id: string }>`
      SELECT thread_id FROM orchestration_v2_projection_threads
      WHERE deleted_at IS NOT NULL AND thread_id IN ${sql.in(kept.map((row) => row.thread_id))}
    `.pipe(NodeSqliteClient.readOnly);
    if (deleted.length === 0) return;
    const gone = deleted.map((row) => row.thread_id);
    yield* choices`DELETE FROM choices WHERE thread_id IN ${choices.in(gone)}`;
    yield* choices`DELETE FROM exceptions WHERE thread_id IN ${choices.in(gone)}`;
  }).pipe(Effect.catch((cause) => Effect.logWarning("let-it-ride.sweep-failed", { cause })));
  yield* forgetDeletedThreads;

  // Rewound turns and queued messages that never ran keep their rows, but nobody acts on them.
  const stillInThread = (item: "items" | "said" | "sent") => sql`
    NOT EXISTS (
      SELECT 1 FROM orchestration_v2_projection_runs AS runs
      WHERE runs.run_id = ${sql(item)}.run_id AND runs.thread_id = ${sql(item)}.thread_id
        AND (
          runs.status = 'rolled_back'
          OR (
            runs.status IN ('queued', 'cancelled')
            AND json_extract(runs.payload_json, '$.startedAt') IS NULL
          )
        )
    )
  `;

  const lastAgentMessage = (threadId: ThreadId, runId: RunId) =>
    sql<{ readonly text: string | null }>`
      SELECT substr(json_extract(payload_json, '$.text'), ${-AGENT_CHARS}) AS text
      FROM orchestration_v2_projection_turn_items AS items
      WHERE thread_id = ${threadId} AND run_id = ${runId} AND type = 'assistant_message'
        AND ${stillInThread("items")}
      ORDER BY ordinal DESC LIMIT 1
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => rows[0]?.text?.trim() ?? ""),
    );

  const threadMessages = (threadId: ThreadId) =>
    sql<{ readonly text: string }>`
      SELECT substr(json_extract(payload_json, '$.text'), 1, ${ASKED_CHARS}) AS text
      FROM orchestration_v2_projection_turn_items AS items
      WHERE thread_id = ${threadId} AND type = 'user_message'
        AND ${stillInThread("items")}
        AND json_extract(payload_json, '$.text') NOT LIKE '/%'
      ORDER BY ordinal
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => rows.map((row) => row.text)),
    );

  // One project's own history: another project's conversations stay out of this one's requests.
  const projectThreads = (threadId: ThreadId) => sql`
    SELECT thread_id FROM orchestration_v2_projection_threads
    WHERE deleted_at IS NULL AND project_id = (
      SELECT project_id FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId}
    )
    ORDER BY updated_at DESC LIMIT ${PAST_THREADS}
  `;

  const pastReplies = (threadId: ThreadId) =>
    sql<{ readonly agent_said: string | null; readonly person_replied: string }>`
      WITH recent AS (
        ${projectThreads(threadId)}
      )
      SELECT
        substr(json_extract(sent.payload_json, '$.text'), 1, ${PAST_REPLY_CHARS}) AS person_replied,
        (
          SELECT substr(json_extract(said.payload_json, '$.text'), ${-PAST_AGENT_CHARS})
          FROM orchestration_v2_projection_turn_items AS said
          WHERE said.thread_id = sent.thread_id AND said.type = 'assistant_message'
            AND said.ordinal < sent.ordinal AND ${stillInThread("said")}
          ORDER BY said.ordinal DESC LIMIT 1
        ) AS agent_said
      FROM recent
      JOIN orchestration_v2_projection_turn_items AS sent
        ON sent.thread_id = recent.thread_id AND sent.type = 'user_message'
      WHERE json_extract(sent.payload_json, '$.createdBy') = 'user'
        AND json_extract(sent.payload_json, '$.creationSource') IN ('web', 'mobile')
        AND json_extract(sent.payload_json, '$.text') NOT LIKE '/%'
        AND ${stillInThread("sent")}
      ORDER BY sent.updated_at DESC LIMIT ${PAST_REPLIES}
    `.pipe(NodeSqliteClient.readOnly);

  /** Suggestions in this project with what was sent after each, latest first. */
  const pastChoices = Effect.fn("LetItRide.pastChoices")(function* (threadId: ThreadId) {
    if (choices === null) return [];
    const threads = yield* sql<{ readonly thread_id: string }>`
      ${projectThreads(threadId)}
    `.pipe(NodeSqliteClient.readOnly);
    const recent = yield* choices<Choice>`
      SELECT run_id, suggestion, sent_by FROM choices
      WHERE sent_by IS NOT NULL
        AND thread_id IN ${choices.in(threads.map((thread) => thread.thread_id))}
      ORDER BY suggested_at DESC LIMIT ${PAST_CHOICES}
    `;
    if (recent.length === 0) return [];
    const replies = yield* sql<{ readonly run_id: string; readonly sent: string | null }>`
      SELECT runs.run_id, (
        SELECT substr(json_extract(sent.payload_json, '$.text'), 1, ${PAST_REPLY_CHARS})
        FROM orchestration_v2_projection_turn_items AS sent
        WHERE sent.thread_id = runs.thread_id AND sent.type = 'user_message'
          AND sent.ordinal > (
            SELECT max(items.ordinal) FROM orchestration_v2_projection_turn_items AS items
            WHERE items.thread_id = runs.thread_id AND items.run_id = runs.run_id
          )
          AND ${stillInThread("sent")}
        ORDER BY sent.ordinal LIMIT 1
      ) AS sent
      FROM orchestration_v2_projection_runs AS runs
      WHERE runs.run_id IN ${sql.in(recent.map((choice) => choice.run_id))}
    `.pipe(NodeSqliteClient.readOnly);
    const sentAfter = new Map(replies.map((reply) => [reply.run_id, reply.sent]));
    return recent.flatMap((choice) => {
      const sent = sentAfter.get(choice.run_id);
      return sent == null ? [] : [{ ...choice, sent }];
    });
  });

  const ask = Effect.fn("LetItRide.ask")(function* (input: LetItRideRecordInput) {
    const [agentSaid, messages, replies, past] = yield* Effect.all([
      lastAgentMessage(input.threadId, input.runId),
      threadMessages(input.threadId),
      pastReplies(input.threadId),
      pastChoices(input.threadId),
    ]).pipe(
      Effect.tapError((cause) => Effect.logWarning("let-it-ride.history-failed", { cause })),
      Effect.mapError(
        () => new LetItRideError({ reason: "failed", detail: "Couldn't read this thread." }),
      ),
    );
    if (agentSaid === "") {
      return yield* new LetItRideError({
        reason: "failed",
        detail: "Couldn't find the agent's last message.",
      });
    }
    // A ride's own messages say nothing about the person's habits or what they want done.
    const automatic = new Set(
      past.filter((choice) => choice.sent_by === "ride").map((choice) => choice.sent.trim()),
    );
    const asked = messages.filter((message) => !automatic.has(message.trim()));
    const { agent_report, agent_ending } = splitEnding(agentSaid);
    const [handover, progress, habit] = yield* Effect.all(
      [
        model.decide(
          { agent_report, agent_ending, suggested_reply: input.suggestion },
          { ...NEEDS_PERSON, ...YOUR_TASTE, ...HARD_TO_UNDO },
        ),
        model.decide(
          {
            // The first message sets the goal, and the latest ones may have moved it.
            person_asked: [...asked.slice(0, 1), ...asked.slice(1).slice(1 - ASKED_MESSAGES)],
            already_sent: messages.slice(-ASKED_MESSAGES),
            agent_ending,
            suggested_reply: input.suggestion,
          },
          MOVES_FORWARD,
        ),
        model.decide(
          {
            agent_ending,
            suggested_reply: input.suggestion,
            past_replies: replies.filter(
              (reply) => reply.agent_said !== null && !automatic.has(reply.person_replied.trim()),
            ),
            past_suggestions: past
              .filter((choice) => choice.sent_by === "person")
              .map(({ suggestion, sent }) => ({ suggested: suggestion, person_sent: sent })),
          },
          WOULD_SEND,
        ),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Effect.mapError((error) => new LetItRideError({ reason: "failed", detail: error.detail })),
    );
    if (Option.isNone(handover) || Option.isNone(progress) || Option.isNone(habit)) {
      return yield* new LetItRideError({
        reason: "not-set-up",
        detail: "Add a decision model key in Settings → Threads → Let it ride.",
      });
    }
    const verdict: LetItRideVerdict = {
      needsPerson: highest(handover.value, NEEDS_PERSON),
      yourTaste: highest(handover.value, YOUR_TASTE),
      hardToUndo: highest(handover.value, HARD_TO_UNDO),
      movesForward: Math.min(
        Math.max(progress.value.advances, progress.value.lands),
        1 - progress.value.repeats,
      ),
      wouldSend: habit.value.wouldSend,
    };
    if (choices !== null) {
      yield* choices`
        INSERT INTO choices (run_id, thread_id, suggestion, verdict)
        VALUES (${input.runId}, ${input.threadId}, ${input.suggestion}, ${encodeVerdict(verdict)})
        ON CONFLICT (run_id) DO UPDATE SET verdict = excluded.verdict
      `.pipe(Effect.catch((cause) => Effect.logWarning("let-it-ride.record-failed", { cause })));
    }
    return verdict;
  });

  const record: LetItRide["Service"]["record"] = Effect.fn("LetItRide.record")(function* (input) {
    if (choices === null) return;
    yield* choices`
      INSERT INTO choices (run_id, thread_id, suggestion, sent_by)
      VALUES (${input.runId}, ${input.threadId}, ${input.suggestion}, ${input.sentBy})
      ON CONFLICT (run_id) DO UPDATE SET sent_by = excluded.sent_by WHERE sent_by IS NULL
    `.pipe(
      Effect.tapError((cause) => Effect.logWarning("let-it-ride.record-failed", { cause })),
      Effect.mapError(
        () => new LetItRideError({ reason: "failed", detail: "Couldn't save this choice." }),
      ),
    );
    yield* forgetDeletedThreads;
  });

  const exceptions: LetItRide["Service"]["exceptions"] = Effect.gen(function* () {
    if (choices === null) return null;
    const rows = yield* choices<{ readonly thread_id: string; readonly riding: number }>`
      SELECT thread_id, riding FROM exceptions
    `;
    return new Map(rows.map((row) => [ThreadId.make(row.thread_id), row.riding === 1]));
  }).pipe(
    Effect.catch((cause) =>
      Effect.as(Effect.logWarning("let-it-ride.exceptions-failed", { cause }), null),
    ),
  );

  const setException = Effect.fn("LetItRide.setException")(
    function* (threadId: ThreadId, riding: boolean | null) {
      if (choices === null) {
        return yield* new LetItRideError({
          reason: "failed",
          detail: "Couldn't open let-it-ride.sqlite.",
        });
      }
      if (riding === null) {
        yield* choices`DELETE FROM exceptions WHERE thread_id = ${threadId}`;
        return;
      }
      yield* choices`
        INSERT INTO exceptions (thread_id, riding) VALUES (${threadId}, ${riding ? 1 : 0})
        ON CONFLICT (thread_id) DO UPDATE SET riding = excluded.riding
      `;
    },
    Effect.catch((cause) =>
      Effect.logWarning("let-it-ride.exception-failed", { cause }).pipe(
        Effect.andThen(
          Effect.fail(
            new LetItRideError({ reason: "failed", detail: "Couldn't save this choice." }),
          ),
        ),
      ),
    ),
  );

  return LetItRide.of({ ask, record, exceptions, setException });
});

export const layer = Layer.effect(LetItRide, make);
