# Clausura DealDesk — Rovo Contract Risk & Approval DAG

**Clausura DealDesk** is an Atlassian Forge app for Sales Operations, Commercial Legal, Finance, and InfoSec teams managing high-value contract approvals across Jira Service Management, Confluence, and **Atlassian Rovo**. It runs 100% on Atlassian infrastructure (`nodejs24.x`, Forge KVS, zero external egress, $0 Forge LLM spend).

## Key Capabilities

- **Native Rovo Agent, Reusable Skills & Reusable Actions**: Ships **Clausura Deal-Desk Assistant** (`rovo:agent`), two reusable `rovo:skill` playbooks (`clause-risk-triage`, `executive-memo-brief`) with bundled reference checklists, and four reusable `action` tools (`score-deal-risk`, `route-approvals`, `record-gate-decision`, `publish-approval-memo`) callable by any Rovo agent.
- **Deterministic Clause & Discount Risk Matrix + Zero-LLM Lexical Redline Scanner**: Scores ACV tier, discount depth, payment terms (`NET_30`/`NET_60`/`NET_90`), and six non-standard clause redlines (`0–100`) with exact policy citations, plus a **negation-aware lexical contract redline scanner** that extracts redlines directly from pasted MSA/DPA clauses with standard fallback prose and zero LLM spend.
- **Topological Multi-Department Approval DAG, CPM Slack & Ghost-Diff Preview**: Enforces `Tier 1 (Sales Ops) -> Tier 2 (Parallel Finance / Legal / InfoSec) -> Tier 3 (Executive VP Deal Desk)` with **Critical Path Method (CPM) slack analysis**, automatic approval reset whenever commercial terms are revised, live SLA breach tracking, and **hover Ghost-Diff previews** of bypassed gates.
- **2D Pareto Counter-Offer & Fast-Track Optimizer**: Bounded discrete-lattice optimizer computing non-dominated counter-offer playbooks (negotiation friction vs. critical-path SLA hours saved and economic yield) with one-click application.
- **Confluence v2 Executive Approval Memo Publisher**: Synthesizes native Atlassian Document Format (ADF panels, tables, status lozenges) + Markdown approval memos via Confluence REST API v2 (`read:space:confluence`, `write:page:confluence`) with live ADF preview and graceful fallback when Confluence is unavailable.
- **Zero-Friction Judge Evaluation**: One-click **Load Demo Deals** and **Reset** controls, auto-binding of the primary demo deal on blank Jira issues, in both light and dark themes.

## Quick Start

```bash
npm install
npm --prefix static/ui install
npm run typecheck
npm run lint
npm run build
```

## Deploy to Atlassian Forge

```bash
forge login
forge register
forge deploy -e production
forge install -e production
```
