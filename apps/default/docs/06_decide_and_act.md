# 06 - Decide and act

An app that decides and acts does more than show rows. A person presses a
button on a row, a flow applies the rules, one AI step or agent picks the next
path, the flow does the work, a person approves what leaves the workspace, and
the row shows the outcome. Worked page: `docs/examples/lead-qualification.md`.

## Who does what

| Part                                  | Job                                                                                                       | Credits               |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------- |
| Rules (`Filter`, `Branch`)            | The decisions with a fixed answer: a missing email, a budget under a limit, a stage that is already final | None                  |
| One AI step (`agent.ask` or `ai.ask`) | The judgment call: it picks ONE path from a fixed list and gives a reason                                 | On every run          |
| Work steps                            | Read and write the row, draft the reply, assign a person                                                  | None, except AI steps |
| `Approval`                            | A person approves before a step that sends, charges or deletes                                            | None                  |
| The app                               | Starts the flow, shows "working", then the outcome or "waiting for approval"                              | None                  |

Put the rules first, so the AI step runs only on the rows that need judgment.
The AI step answers with structured output whose `path` is an `enum` of the
path names, and the `Branch` after it has one path for each name plus a
fallback path for "needs a person". So the AI picks a path, and it never
invents one. Each AI or agent step uses credits on every run, so a flow has
one judgment step, not one per path.

## Which call starts the flow

| The flow                                                                 | The call                                                            | What the page reads            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------- | ------------------------------ |
| Has no `Approval`, ends in under a minute, and the page shows its answer | `runFlow` on a webhook trigger that ends in an "HTTP response" step | `output` (every value is text) |
| Has an `Approval`, or runs longer                                        | `submitForm` on a form trigger. It returns the `flowRunId` at once  | `getFlowRuns`, then the row    |

`runFlow` waits for the whole run. A run that waits for an approver can wait
for days, so `runFlow` stops after about 6 minutes with "The automation did not
answer". Start such a flow with `submitForm`. A `task.added` flow starts with no
click and leaves no run id on the row, so use it only for a flow with no
approval step.

## Send the row id only

A form trigger takes a post from anyone who can open the app, so every value
in it is a claim. The page sends the row id only (`leadId`). The flow reads
the facts, the stage and the email address from the row with `task.get`, so a
visitor cannot change a budget or a recipient by posting their own values.

## What a row shows: one pure function

A row has two facts: its Stage, which the flow writes, and the status of its
last run, which the page reads with `getFlowRuns` (the row's Run field holds
the run id). One pure function turns the two into the one label and the one
action of the row, and the page renders from it only. No effect writes a
Stage: a value such as "Not approved" is derived on each load, and only a
person's click writes a Stage by hand.

`run` is `none` when the row's Run field is empty or blank (`runViewOf` trims
it), and `unknown` when the page has not found the run yet or lost it. A blank
Stage counts as empty. The rules, in order:

| Stage                                                                             | Run                             | Label                                                              | Action        |
| --------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------ | ------------- |
| Final (`Proposal sent`, `Nurture`, `Not a fit`, `Needs a person`, `Not approved`) | any                             | The Stage                                                          | none          |
| `Waiting for approval`                                                            | `failed`                        | "The send did not finish after approval. Open the run in Taskade." | Check again   |
| Empty, blank or `New`                                                             | `failed`                        | "This did not finish"                                              | Try again     |
| `Waiting for approval`                                                            | `filtered`                      | "Not approved" (a reject, or no decision in 3 days)                | none          |
| Empty, blank or `New`                                                             | `filtered`                      | "No action needed" (a rule stopped it)                             | Qualify again |
| any                                                                               | `waiting`                       | "Waiting for approval"                                             | Check again   |
| any                                                                               | `running`                       | "Working on it"                                                    | Check again   |
| any                                                                               | `unknown`                       | "Checking the run"                                                 | Check again   |
| Not final                                                                         | `completed`                     | "Finished" (the rows are older than the run)                       | Check again   |
| `Waiting for approval`                                                            | `none`                          | "Waiting for approval"                                             | Check again   |
| Empty, blank or `New`                                                             | `none` (also a blank Run field) | "New"                                                              | Qualify       |

So Qualify starts a run only when the row has no run, or its last run ended and
changed nothing. A run that is unresolved (`running`, `waiting`, `unknown`)
gets "Check again", never a second run. "Qualify again" after `filtered` is
safe: the new run passes the flow's Stage rule only while the Stage is still
`New`, and that rule runs before any AI step.

A failed send never starts the flow again, because the send can have gone out
and the Stage rule stops a row that is not `New`. The owner opens the run in
Taskade, and "Check again" reads the rows again.

```ts
// src/lib/row-view.ts
export type RunView =
  | 'none'
  | 'running'
  | 'waiting'
  | 'completed'
  | 'failed'
  | 'filtered'
  | 'unknown';
export type RowAction = 'qualify' | 'retry' | 'check' | 'none';

export const FINAL_STAGES = [
  'Proposal sent',
  'Nurture',
  'Not a fit',
  'Needs a person',
  'Not approved',
];
export const WAITING_STAGE = 'Waiting for approval';

/** The label and the one action of a row, from its Stage label and its last run. */
export function rowView(
  rawStage: string | null,
  run: RunView,
): { label: string; action: RowAction } {
  const stage = rawStage == null || rawStage.trim() === '' ? null : rawStage.trim();
  const waiting = stage === WAITING_STAGE;
  if (stage != null && FINAL_STAGES.includes(stage)) return { label: stage, action: 'none' };
  if (run === 'failed') {
    return waiting
      ? {
          label: 'The send did not finish after approval. Open the run in Taskade.',
          action: 'check', // reads the rows again, in case the flow wrote more before it failed
        }
      : { label: 'This did not finish', action: 'retry' };
  }
  if (run === 'filtered') {
    return waiting
      ? { label: 'Not approved', action: 'none' }
      : { label: 'No action needed', action: 'retry' };
  }
  if (run === 'waiting') return { label: WAITING_STAGE, action: 'check' };
  if (run === 'running') return { label: 'Working on it', action: 'check' };
  if (run === 'unknown') return { label: 'Checking the run', action: 'check' };
  // A completed run on a row that is not final: the rows are older than the run.
  if (run === 'completed') return { label: 'Finished', action: 'check' };
  if (waiting) return { label: WAITING_STAGE, action: 'check' };
  return { label: 'New', action: 'qualify' };
}

/** The run id in a Run field, or null for an empty or blank field. */
export function runIdOf(value: string | null): string | null {
  const id = value?.trim() ?? '';
  return id === '' ? null : id;
}

/** The run status of a row: `none` with no run id, `unknown` before the run is found. */
export function runViewOf(value: string | null, statuses: Record<string, RunView>): RunView {
  const id = runIdOf(value);
  return id == null ? 'none' : (statuses[id] ?? 'unknown');
}
```

Pass the Stage as its label (`getFieldLabel(row, '@stage')`), so it compares
with the option names above.

While a run waits, each approver gets a Taskade notification and an email with
a Review link, and decides there. The app shows the wait and does not decide.
An approver who rejects, or no decision within the `timeout` of the `Approval`
(3 days, then reject, by default: `onTimeout` can be set to `"approve"`), ends
the run as `filtered`, and no later step runs. Keep an `Approval` out of a
`Loop`: a reject there ends only that iteration, and the run goes on.

## Reading the runs

Never call `submitForm` or `runFlow` on a timer. The page has ONE poller for
all its rows, never one per row. It calls `getFlowRuns` every 4 seconds only
while a run that it follows is `running`, and it stops when none is or after
75 checks. A `waiting` run stops it too, because an approval can take days:
the row keeps "Check again", and the press starts the poller again. The hook asks
the page to `refresh()` the rows once when a run that it follows changes
status, and once when it first sees a run that already ended before the rows
were read. "Check again" reads the rows and the runs, so every row that is not
final keeps an action. The whole app shares 300 reads a
minute, and one poller in one tab uses 15.

`getFlowRuns` returns the newest runs first, at most 50 a page. A timed check
reads one page. The first check after a load or a "Check again" follows
`nextCursor` for up to 4 pages (200 runs), and stops once it finds every run.
A run that it does not find is `unknown`. A read that fails makes every run
`unknown`, never `failed`.

## The hook

Create this file in the app first (it is app code, not a protected file):

```ts
// src/hooks/use-flow-runs.ts
import { useEffect, useRef, useState } from 'react';

import { getFlowRuns } from '@/lib/genesis-flows';
import { runViewOf, type RunView } from '@/lib/row-view';

const CHECK_EVERY_MS = 4000;
const MAX_CHECKS = 75; // about 5 minutes, then the row offers "Check again"
const NEW_RUN_GRACE_CHECKS = 3; // a run that just started can be missing from the first read
const MAX_PAGES = 4; // the first check reads up to 200 runs (50 a page)

const KNOWN = ['running', 'waiting', 'completed', 'failed', 'filtered'];
const ENDED = ['completed', 'failed', 'filtered']; // a run that can have changed its row

export type PollStep = {
  statuses: Record<string, RunView>;
  /** The sorted `id:status` pairs: a change of any followed run changes it. */
  signature: string;
  /** Read the rows again: a followed run ended before the rows were read, or changed status. */
  refresh: boolean;
  /** Check again in 4 seconds: a run is still running. */
  again: boolean;
};

/**
 * One check of the poller, as a pure function. `ids` are sorted, `found` is the
 * run status by id that the check read, or null when the read failed, and
 * `checks` counts the checks since the last start of the poller.
 */
export function pollStep(
  prevSignature: string,
  ids: string[],
  found: Map<string, string> | null,
  checks: number,
): PollStep {
  const statuses: Record<string, RunView> = {};
  for (const id of ids) {
    const status = found?.get(id);
    if (found == null) statuses[id] = 'unknown';
    else if (status != null && KNOWN.includes(status)) statuses[id] = status as RunView;
    else statuses[id] = status == null && checks <= NEW_RUN_GRACE_CHECKS ? 'running' : 'unknown';
  }
  const signature = ids.map((id) => `${id}:${statuses[id]}`).join(',');
  const prev = new Map(
    prevSignature
      .split(',')
      .filter((pair) => pair !== '')
      .map((pair) => [pair.slice(0, pair.lastIndexOf(':')), pair.slice(pair.lastIndexOf(':') + 1)]),
  );
  return {
    statuses,
    signature,
    refresh: ids.some((id) => {
      const before = prev.get(id);
      const now = statuses[id] ?? 'unknown';
      // A run seen for the first time counts only when it already ended. The same
      // signature twice gives no refresh, so the refresh after an ended run ends there.
      return before == null ? ENDED.includes(now) : before !== now && now !== 'unknown';
    }),
    again: found != null && checks < MAX_CHECKS && ids.some((id) => statuses[id] === 'running'),
  };
}

/** One poller for every run that the page follows. `onChange` reads the rows again. */
export function useFlowRuns(flowId: string, runIds: string[], onChange: () => void) {
  const [statuses, setStatuses] = useState<Record<string, RunView>>({});
  const [round, setRound] = useState(0);
  const signature = useRef('');
  const changed = useRef(onChange);
  changed.current = onChange;
  const key = [...new Set(runIds)].sort().join(',');

  useEffect(() => {
    const ids = key === '' ? [] : key.split(',');
    if (ids.length === 0) return; // no run id on any row: nothing to read
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let checks = 0;
    const check = async () => {
      checks += 1;
      let found: Map<string, string> | null = new Map();
      try {
        let cursor: string | undefined;
        for (let page = 0; page < (checks === 1 ? MAX_PAGES : 1); page += 1) {
          const { runs, nextCursor } = await getFlowRuns(flowId, { limit: 50, cursor });
          for (const run of runs) found.set(run.id, run.status);
          if (nextCursor == null || ids.every((id) => found?.has(id))) break;
          cursor = nextCursor;
        }
      } catch {
        found = null;
      }
      if (stopped) return;
      const step = pollStep(signature.current, ids, found, checks);
      signature.current = step.signature;
      setStatuses(step.statuses);
      if (step.refresh) changed.current();
      if (step.again) timer = setTimeout(() => void check(), CHECK_EVERY_MS);
    };
    void check();
    return () => {
      stopped = true;
      if (timer != null) clearTimeout(timer);
    };
  }, [flowId, key, round]);

  return {
    runView: (runField: string | null) => runViewOf(runField, statuses),
    // Check again reads the rows and the runs, so a stale Stage never stays.
    checkAgain: () => {
      changed.current();
      setRound((n) => n + 1);
    },
  };
}
```

## The button

Each press runs an agent step on the owner's credits, so the page sits under
`/admin` behind `<RequireRole role="admin">`, and the owner turns on "Require
sign-in to use this app": the role only changes what the page shows
(`docs/HOW_TO_USE.md`, "Admin and member pages").

- Pass `idempotencyKey` built from the row: `qualify-${lead.id}`. A double
  click then starts one run. A retry names the run that ended:
  `qualify-${lead.id}-after-${runId}`, so it gets a new key, also after a
  reload.
- Pass exactly the fields that the trigger declares: the row id only.
- Right after `submitForm` returns, write the `flowRunId` into the row's Run
  field with `updateNode`, before anything else. A non-empty `ignoredKeys`
  then shows as an error. If that write fails, keep the `flowRunId` in page
  state and show a button that repeats only the write, never a second
  `submitForm`: a row with no Run id cannot find its run again.
- The hook calls `refresh()` when a followed run changes status or is first
  seen ended, so the row shows the Stage that the flow wrote. The page follows only the
  runs of rows that are not final, and reads a Run field with `runIdOf`.

## Page states

- Loading: a skeleton shaped like the list (`useLiveNodes` is `loading`).
- Error before the first load: a card with Retry. After a load: a quiet line.
- Empty: "No leads yet. New leads show here." Never invent rows to fill it.
- Per row: the label and the action from `rowView`, nothing else.

## The flow, in short

1. Trigger: a form trigger with `leadId` only.
2. `task.get` reads the row: the facts, the Stage and the email address.
3. `Filter`: continue only when the Stage is empty or `New` and the facts are
   there.
4. `Branch` on rules: a plain case takes its path with no AI step (a budget
   under the floor is `Not a fit`). The fallback path holds steps 5 to 8.
5. One `agent.ask` (or `ai.ask` when no agent fits) with structured output:
   `output` is `{ type: 'json_schema', schema }`, and the schema has `path` (an
   `enum` of the path names) and `reason`, both in `required`.
6. `updateCustomFields` writes the Reason on the row.
7. A `Branch` on `path`: one path per name and a fallback path (`condition:
null`) that sets Stage to `Needs a person`.
8. In the path that sends: draft with AI, write Stage `Waiting for approval`,
   then `Approval`, then the send step, then Stage `Proposal sent`. Every AI
   step comes before the `Approval`.

The send step to an outside address is Gmail `sendEmail` (it needs a
connected Gmail account and a paid plan) or Outlook `outlook.sendEmail` (a
connected Outlook account). `notify.email` reaches only members of this
workspace: for any other address it sends nothing, and the run still reports
success.

The full recipe with more examples: `/skills/taskade/decide-and-act/SKILL.md`,
when that file exists.
