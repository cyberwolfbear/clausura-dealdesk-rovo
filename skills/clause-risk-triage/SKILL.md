---
name: clause-risk-triage
description: Score commercial contract redlines and identify unblocked multi-department approval gates.
---

# Clause Risk & DAG Triage Playbook

Use this skill whenever a user asks to assess commercial risk, explain why a deal requires Legal/Finance/InfoSec sign-off, or identify which department is blocking signature.

## Workflow
1. Call `score-deal-risk` with the requested `dealId` (or Jira issue key).
2. Call `route-approvals` with the same `dealId` to obtain the deterministic DAG topology, currently unblocked gates, and SLA status.
3. Cross-check the policy triggers in `references/risk-thresholds.md`.
4. Return a concise executive brief listing:
   - Risk score (`0-100`) and band (`LOW`, `MODERATE`, `ELEVATED`, `CRITICAL`)
   - Top policy triggers driving the score
   - Currently `READY` (actionable) vs `LOCKED` vs `APPROVED` vs `REJECTED` gates
   - Any `AT_RISK` or `BREACHED` SLA escalations.
