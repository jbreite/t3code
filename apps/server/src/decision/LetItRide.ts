import type { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type LetItRideAskInput,
  LetItRideError,
  type LetItRideVerdict,
} from "@t3tools/contracts/letItRide";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";

import * as DecisionModel from "./DecisionModel.ts";

/** Decides whether a suggested prompt can send itself or needs the person. */
export class LetItRide extends Context.Service<
  LetItRide,
  { readonly ask: (input: LetItRideAskInput) => Effect.Effect<LetItRideVerdict, LetItRideError> }
>()("t3/decision/LetItRide") {}

const PAST_THREADS = 20;
const PAST_REPLIES = 20;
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

// Pushing commits to a branch is ordinary work and rides on.
const HARD_TO_UNDO = {
  merging: {
    instructions:
      "Would doing what `suggested_reply` agrees to merge a branch or act on a pull request?",
    criteria: {
      true: "It merges, or it opens, approves, closes or merges a pull request",
      false: "It commits, pushes commits to a branch, or changes code",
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
        "It changes code or the text inside an app, commits or pushes code, writes a file, or tells this person something",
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
  // Testing, committing or pushing finished work is rarely in the request itself.
  lands: {
    instructions:
      "Does `suggested_reply` ask to test, commit or push the work that `agent_ending` describes?",
    criteria: {
      true: "It runs tests on that work, commits it, or pushes it",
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

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const model = yield* DecisionModel.DecisionModel;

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
  const pastReplies = (threadId: ThreadId) =>
    sql<{ readonly agent_said: string | null; readonly person_replied: string }>`
      WITH recent AS (
        SELECT thread_id FROM orchestration_v2_projection_threads
        WHERE deleted_at IS NULL AND project_id = (
          SELECT project_id FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId}
        )
        ORDER BY updated_at DESC LIMIT ${PAST_THREADS}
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

  const ask = Effect.fn("LetItRide.ask")(function* (input: LetItRideAskInput) {
    const [agentSaid, messages, replies] = yield* Effect.all([
      lastAgentMessage(input.threadId, input.runId),
      threadMessages(input.threadId),
      pastReplies(input.threadId),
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
      input.decisions.filter((decision) => decision.auto).map((decision) => decision.sent.trim()),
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
            past_suggestions: input.decisions
              .filter((decision) => !decision.auto)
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
    return {
      needsPerson: highest(handover.value, NEEDS_PERSON),
      yourTaste: highest(handover.value, YOUR_TASTE),
      hardToUndo: highest(handover.value, HARD_TO_UNDO),
      movesForward: Math.min(
        Math.max(progress.value.advances, progress.value.lands),
        1 - progress.value.repeats,
      ),
      wouldSend: habit.value.wouldSend,
    };
  });

  return LetItRide.of({ ask });
});

export const layer = Layer.effect(LetItRide, make);
