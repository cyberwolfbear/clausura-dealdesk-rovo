---
name: executive-memo-brief
description: Record gate sign-off decisions and publish structured Confluence deal-desk approval memos.
---

# Executive Approval Memo Brief Playbook

Use this skill when an authorized stakeholder records an approval/rejection or requests a Confluence executive deal-desk memo.

## Workflow
1. If recording a decision, call `record-gate-decision` with `dealId`, `department`, `decision` (`APPROVED` or `REJECTED`), and explicit `rationale`.
2. Verify the updated DAG state returned by the action—never claim a deal is approved if any required gate remains `READY` or `LOCKED`.
3. Call `publish-approval-memo` with `dealId` and optional `spaceKey` (default `LEGAL`).
4. Format the response following `references/memo-format.md`, including the Confluence page URL when published or the copyable Markdown brief if Confluence write access is unavailable.
