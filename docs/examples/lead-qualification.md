# Example: a lead page that decides and acts

A lead comes in. The owner presses Qualify. A flow checks the rules, the sales
agent picks one path, the flow drafts a proposal, the owner approves it, and
the flow sends it. The page shows each step. Copy the moves, not the words or
field names. The pattern, the row table and the run rules:
`docs/06_decide_and_act.md`.

Before you copy this page, create two files from `docs/06_decide_and_act.md`:
`src/lib/row-view.ts` ("What a row shows") and `src/hooks/use-flow-runs.ts`
("The hook"). The template does not ship them. Route this page under `/admin`
behind sign-in, as "The button" in that doc says. The page renders each row from
`rowView` only, and no effect writes a Stage.

```tsx
import { useState } from 'react';

import { useFlowRuns } from '@/hooks/use-flow-runs';
import { useLiveNodes } from '@/hooks/use-live-nodes';
import {
  getFieldLabel,
  getFieldValue,
  getTitle,
  updateNode,
  type GenesisNode,
} from '@/lib/genesis-data';
import { submitForm } from '@/lib/genesis-flows';
import { FINAL_STAGES, rowView, runIdOf } from '@/lib/row-view';

const LEADS_ID = 'your-leads-project-id';
const QUALIFY_FLOW_ID = 'your-qualify-flow-id'; // a form-trigger flow with an Approval step

export default function LeadsPage() {
  const { nodes, loading, error, updatedAt, refresh } = useLiveNodes(LEADS_ID);
  // Follow the run of each row that is not final. A blank Run field is no run.
  const runIds = nodes.flatMap((lead) =>
    FINAL_STAGES.includes(getFieldLabel(lead, '@stage') ?? '')
      ? []
      : (runIdOf(getFieldValue(lead, 'Run')) ?? []),
  );
  // The hook reads the rows again each time the status of a followed run changes.
  const { runView, checkAgain } = useFlowRuns(QUALIFY_FLOW_ID, runIds, () => void refresh());
  // A run that started but whose id did not reach the Run field, by lead id.
  const [unsaved, setUnsaved] = useState<Record<string, string>>({});

  async function saveRun(leadId: string, flowRunId: string) {
    try {
      await updateNode(LEADS_ID, leadId, { Run: flowRunId });
      setUnsaved((prev) => {
        const next = { ...prev };
        delete next[leadId];
        return next;
      });
    } catch {
      // Keep the id: a retry repeats only this write, never a second submitForm.
      setUnsaved((prev) => ({ ...prev, [leadId]: flowRunId }));
    }
  }

  async function qualify(lead: GenesisNode) {
    const lastRun = runIdOf(getFieldValue(lead, 'Run'));
    const key = lastRun == null ? `qualify-${lead.id}` : `qualify-${lead.id}-after-${lastRun}`;
    try {
      // Exactly the field the trigger declares. The flow reads the facts from the row.
      const { flowRunId, ignoredKeys } = await submitForm(
        QUALIFY_FLOW_ID,
        { leadId: lead.id },
        { idempotencyKey: key },
      );
      if (flowRunId != null) await saveRun(lead.id, flowRunId);
      if (ignoredKeys.length > 0)
        throw new Error(`The automation did not take: ${ignoredKeys.join(', ')}`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'The automation did not start.');
    } finally {
      await refresh();
    }
  }

  if (loading)
    return <div className="mx-auto mt-10 h-40 max-w-3xl animate-pulse rounded-2xl bg-muted" />;
  if (error != null && updatedAt == null) {
    return <button onClick={() => void refresh()}>We could not load your leads. Retry</button>;
  }
  if (nodes.length === 0) {
    return (
      <p className="mt-10 text-center text-muted-foreground">No leads yet. New leads show here.</p>
    );
  }

  return (
    <main className="mx-auto max-w-3xl space-y-3 px-5 py-10">
      {error != null && (
        <p className="text-sm text-muted-foreground">Showing your most recent records.</p>
      )}
      {nodes.map((lead) => {
        const view = rowView(getFieldLabel(lead, '@stage'), runView(getFieldValue(lead, 'Run')));
        const reason = getFieldValue(lead, 'Reason');
        const pendingRun = unsaved[lead.id];
        return (
          <div
            key={lead.id}
            className="flex items-start justify-between gap-4 rounded-2xl border border-border/60 bg-card/60 p-4"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">
                {getTitle(lead, 'Name') ?? 'Unnamed lead'}
              </p>
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {pendingRun != null ? 'The run started, but the page did not save it.' : view.label}
                {reason != null && ` - ${reason}`}
              </p>
            </div>
            {pendingRun != null && (
              <button onClick={() => void saveRun(lead.id, pendingRun).then(() => refresh())}>
                Save the run again
              </button>
            )}
            {pendingRun == null && view.action === 'check' && (
              <button onClick={checkAgain}>Check again</button>
            )}
            {pendingRun == null && view.action === 'qualify' && (
              <button onClick={() => void qualify(lead)}>Qualify</button>
            )}
            {pendingRun == null && view.action === 'retry' && (
              <button onClick={() => void qualify(lead)}>Qualify again</button>
            )}
          </div>
        );
      })}
    </main>
  );
}
```

## The flow behind the button

Built with `TaskadeAutomationManageTool`. Ids and field ids are placeholders.
`get` is the id of the `task.get` step, and `agent` the id of the agent step.

```tsx
<CustomTrigger id="trigger" kind="form" inputSchema={{ leadId: { type: 'string' } }}>
  <Action
    displayName="Read the lead"
    action="@taskade/automade-internalpiece-taskade/task.get"
    $projectId="<leads project id>"
    $nodeId={{ type: 'liquid_expr', expr: '{{ trigger["leadId"] }}' }}
  />
  <Filter
    displayName="Only a new lead with a need and an email"
    condition={{
      type: 'condition_expr',
      expr: '(isTextEmpty(action["get"]["fields/@stage"]) && isTextNotEmpty(action["get"]["fields/@need"]) && isTextNotEmpty(action["get"]["fields/@email"])) || (textCompare("text_matches", action["get"]["fields/@stage"], "New") && isTextNotEmpty(action["get"]["fields/@need"]) && isTextNotEmpty(action["get"]["fields/@email"]))',
    }}
  />
  <Branch displayName="Budget rule">
    <BranchPath
      displayName="Under the floor"
      condition={{
        type: 'condition_expr',
        expr: 'textCompare("number_less_than", action["get"]["fields/@budget"], "2000")',
      }}
    >
      {/* updateCustomFields: Stage "Not a fit", Reason "Budget under 2,000". No AI step */}
    </BranchPath>
    <BranchPath displayName="Needs judgment" condition={null}>
      <Action
        displayName="Sales agent picks a path"
        action="@taskade/automade-internalpiece-openai/agent.ask"
        $agentId="<sales agent id>"
        $outputType="structuredoutput"
        $input={{
          type: 'liquid_expr',
          expr: 'Budget: {{ action["get"]["fields/@budget"] }}. Need: {{ action["get"]["fields/@need"] }}. Pick hot, nurture or not_a_fit.',
        }}
        $output={{
          type: 'json_schema',
          schema: {
            type: 'object',
            required: ['path', 'reason'],
            properties: {
              path: { type: 'string', enum: ['hot', 'nurture', 'not_a_fit'] },
              reason: { type: 'string' },
            },
          },
        }}
      />
      {/* updateCustomFields: Reason from action["agent"]["reason"] */}
      <Branch displayName="Route by the agent's path">
        <BranchPath
          displayName="Hot"
          condition={{
            type: 'condition_expr',
            expr: 'textCompare("text_matches", action["agent"]["path"], "hot")',
          }}
        >
          {/* ai.ask drafts the proposal -> updateCustomFields Stage "Waiting for approval"
              -> Approval (approvers: the owner, timeout P3D, onTimeout reject)
              -> Gmail sendEmail: `to` from action["get"]["fields/@email"], `subject`, `bodyText` from the draft
                 (a connected Gmail account, paid plan)
              -> updateCustomFields Stage "Proposal sent" -> task.setDueDate in 3 days */}
        </BranchPath>
        <BranchPath
          displayName="Nurture"
          condition={{
            type: 'condition_expr',
            expr: 'textCompare("text_matches", action["agent"]["path"], "nurture")',
          }}
        >
          {/* updateCustomFields Stage "Nurture" -> task.setDueDate in 2 weeks */}
        </BranchPath>
        <BranchPath
          displayName="Not a fit"
          condition={{
            type: 'condition_expr',
            expr: 'textCompare("text_matches", action["agent"]["path"], "not_a_fit")',
          }}
        >
          {/* updateCustomFields Stage "Not a fit" */}
        </BranchPath>
        <BranchPath displayName="Needs a person" condition={null}>
          {/* any other answer: Stage "Needs a person", so no run fails on an odd answer */}
        </BranchPath>
      </Branch>
    </BranchPath>
  </Branch>
</CustomTrigger>
```

A reject or no decision in 3 days stops the run at the approval step, and the
page then shows "Not approved". The agent step and the draft step use credits
on every run. The `Filter`, the `Branch` steps and the writes use none.
