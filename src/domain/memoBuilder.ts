import { evaluateApprovalDag } from './approvalDag';
import { evaluateDealRisk } from './riskEngine';
import type {
  ApprovalGateNode,
  DealRecord,
  DealVerdict,
  GateState,
  MemoArtifact,
  RiskBand
} from './types';

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim();
}

function fnv1aHex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).toUpperCase().padStart(8, '0');
}

function computeCanonicalDigest(
  deal: DealRecord,
  riskScore: number,
  verdict: DealVerdict,
  gates: readonly ApprovalGateNode[]
): string {
  const canonical = [
    deal.id,
    deal.issueKey,
    String(deal.acvUsd),
    String(deal.discountPercent),
    deal.paymentTerms,
    [...deal.clauseFlags].sort().join(','),
    String(riskScore),
    verdict,
    gates
      .map(
        (g) =>
          `${g.department}:${g.state}:${g.decision?.actorId ?? 'NONE'}:${g.decision?.decidedAt ?? 'PENDING'}`
      )
      .join('|')
  ].join('::');
  const partA = fnv1aHex(canonical, 0x811c9dc5);
  const partB = fnv1aHex(`${canonical}::CLAUSURA`, 0x050c5d1f);
  return `CLS-${partA}-${partB}`;
}

function adfStatus(text: string, color: 'green' | 'yellow' | 'red' | 'blue' | 'neutral') {
  return {
    type: 'status',
    attrs: { text, color, style: '' }
  };
}

function adfText(text: string, strong = false) {
  return strong
    ? { type: 'text', text, marks: [{ type: 'strong' }] }
    : { type: 'text', text };
}

function adfCell(content: unknown[], header = false) {
  return {
    type: header ? 'tableHeader' : 'tableCell',
    attrs: {},
    content
  };
}

function gateStatusColor(state: GateState): 'green' | 'blue' | 'red' | 'neutral' {
  if (state === 'APPROVED') {
    return 'green';
  }
  if (state === 'READY') {
    return 'blue';
  }
  if (state === 'REJECTED') {
    return 'red';
  }
  return 'neutral';
}

function riskStatusColor(band: RiskBand): 'green' | 'yellow' | 'red' {
  if (band === 'LOW') {
    return 'green';
  }
  if (band === 'CRITICAL') {
    return 'red';
  }
  return 'yellow';
}

function verdictPanelType(verdict: DealVerdict): 'success' | 'error' | 'warning' {
  if (verdict === 'APPROVED_FOR_SIGNATURE') {
    return 'success';
  }
  if (verdict === 'BLOCKED_REJECTED') {
    return 'error';
  }
  return 'warning';
}

export function buildApprovalMemo(
  deal: DealRecord,
  nowIso: string = new Date().toISOString()
): MemoArtifact {
  const risk = evaluateDealRisk(deal);
  const dag = evaluateApprovalDag(deal, nowIso);
  const digestHash = computeCanonicalDigest(deal, risk.score, dag.verdict, dag.gates);
  const title = `Deal-Desk Approval Memo — ${deal.id} (${deal.customerName})`;

  const factorLines =
    risk.factors.length > 0
      ? risk.factors.map((f) => `- **${f.label}** (+${f.points} pts): ${f.policyTrigger}`).join('\n')
      : '- Standard commercial terms (no elevated risk triggers).';

  const gateLines = dag.gates
    .map((g) => {
      const who = g.decision ? `${g.decision.actorName} (${g.decision.decidedAt.slice(0, 16)})` : 'Pending';
      const timing = g.isCriticalPath
        ? `${g.durationHours}h · CRITICAL (0h slack)`
        : `${g.durationHours}h (${g.slackHours}h slack)`;
      const note = g.decision ? g.decision.rationale : g.triggerReason;
      return `| ${escapeMdCell(g.label)} | ${g.state} | ${timing} | ${escapeMdCell(who)} | ${escapeMdCell(note)} |`;
    })
    .join('\n');

  const markdown = [
    `# ${title}`,
    '',
    `- **Jira Issue**: ${deal.issueKey}`,
    `- **Contract**: ${deal.contractTitle}`,
    `- **ACV / Term / Discount**: $${deal.acvUsd.toLocaleString('en-US')} · ${deal.termMonths} months · ${deal.discountPercent}% discount · ${deal.paymentTerms}`,
    `- **Overall Verdict**: ${dag.verdict} (${dag.completedCount}/${dag.requiredCount} gates approved)`,
    `- **SLA & CPM Forecast**: ${dag.slaStatus} (${dag.elapsedHours}h elapsed / ${deal.slaTargetHours}h target · ${dag.criticalPathRemainingHours}h critical path remaining)`,
    `- **Canonical Digest**: \`${digestHash}\``,
    '',
    `## Risk Assessment (${risk.score}/100 — ${risk.band})`,
    factorLines,
    '',
    '## Approval DAG & Critical Path Sign-Offs',
    '| Department | State | CPM Timing | Signer | Notes |',
    '| :--- | :--- | :--- | :--- | :--- |',
    gateLines
  ].join('\n');

  const riskRows =
    risk.factors.length > 0
      ? risk.factors.map((f) => ({
          type: 'tableRow',
          content: [
            adfCell([{ type: 'paragraph', content: [adfText(f.label, true)] }]),
            adfCell([
              {
                type: 'paragraph',
                content: [adfStatus(`+${f.points} PTS`, f.points >= 20 ? 'red' : f.points >= 12 ? 'yellow' : 'blue')]
              }
            ]),
            adfCell([{ type: 'paragraph', content: [adfText(f.policyTrigger)] }])
          ]
        }))
      : [
          {
            type: 'tableRow',
            content: [
              adfCell([{ type: 'paragraph', content: [adfText('Standard Commercial Paper', true)] }]),
              adfCell([{ type: 'paragraph', content: [adfStatus('0 PTS', 'green')] }]),
              adfCell([{ type: 'paragraph', content: [adfText('No elevated commercial or legal triggers.')] }])
            ]
          }
        ];

  const gateRows = dag.gates.map((g) => {
    const statusNodes: unknown[] = [adfStatus(g.state, gateStatusColor(g.state))];
    if (g.isCriticalPath) {
      statusNodes.push(adfText(' '), adfStatus('CRITICAL PATH', 'red'));
    }
    const cpmText =
      g.durationHours === 0
        ? 'Completed (0h)'
        : `${g.durationHours}h · ES ${g.esHours}h / EF ${g.efHours}h · Slack ${g.slackHours}h`;
    const signerText = g.decision
      ? `${g.decision.actorName} (${g.decision.decidedAt.slice(0, 16)}) — ${g.decision.rationale}`
      : g.triggerReason;

    return {
      type: 'tableRow',
      content: [
        adfCell([{ type: 'paragraph', content: [adfText(g.label, true)] }]),
        adfCell([{ type: 'paragraph', content: statusNodes }]),
        adfCell([{ type: 'paragraph', content: [adfText(cpmText)] }]),
        adfCell([{ type: 'paragraph', content: [adfText(signerText)] }])
      ]
    };
  });

  const adf: Record<string, unknown> = {
    version: 1,
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 1 },
        content: [adfText(title)]
      },
      {
        type: 'panel',
        attrs: { panelType: verdictPanelType(dag.verdict) },
        content: [
          {
            type: 'paragraph',
            content: [
              adfText('Verdict: ', true),
              adfStatus(
                dag.verdict.replace(/_/g, ' '),
                dag.verdict === 'APPROVED_FOR_SIGNATURE'
                  ? 'green'
                  : dag.verdict === 'BLOCKED_REJECTED'
                    ? 'red'
                    : 'yellow'
              ),
              adfText('   Risk: ', true),
              adfStatus(`${risk.score}/100 ${risk.band}`, riskStatusColor(risk.band)),
              adfText('   SLA: ', true),
              adfStatus(
                dag.slaStatus.replace('_', ' '),
                dag.slaStatus === 'ON_TRACK' ? 'green' : dag.slaStatus === 'BREACHED' ? 'red' : 'yellow'
              )
            ]
          },
          {
            type: 'paragraph',
            content: [
              adfText(
                `${deal.issueKey} · ${deal.contractTitle} · ACV $${deal.acvUsd.toLocaleString('en-US')} · ${deal.discountPercent}% discount · ${deal.paymentTerms} · Critical Path Remaining: ${dag.criticalPathRemainingHours}h`
              )
            ]
          }
        ]
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [adfText(`Commercial & Legal Risk Breakdown (${risk.score}/100)`)]
      },
      {
        type: 'table',
        attrs: { isNumberColumnEnabled: false, layout: 'default' },
        content: [
          {
            type: 'tableRow',
            content: [
              adfCell([{ type: 'paragraph', content: [adfText('Risk Factor', true)] }], true),
              adfCell([{ type: 'paragraph', content: [adfText('Weight', true)] }], true),
              adfCell([{ type: 'paragraph', content: [adfText('Policy Citation', true)] }], true)
            ]
          },
          ...riskRows
        ]
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [adfText(`Approval DAG & Critical Path Audit (${dag.completedCount}/${dag.requiredCount} Cleared)`)]
      },
      {
        type: 'table',
        attrs: { isNumberColumnEnabled: false, layout: 'default' },
        content: [
          {
            type: 'tableRow',
            content: [
              adfCell([{ type: 'paragraph', content: [adfText('Department Gate', true)] }], true),
              adfCell([{ type: 'paragraph', content: [adfText('Status / CPM', true)] }], true),
              adfCell([{ type: 'paragraph', content: [adfText('Schedule Window', true)] }], true),
              adfCell([{ type: 'paragraph', content: [adfText('Signer & Rationale / Trigger', true)] }], true)
            ]
          },
          ...gateRows
        ]
      },
      {
        type: 'panel',
        attrs: { panelType: 'info' },
        content: [
          {
            type: 'paragraph',
            content: [
              adfText('Canonical Audit Digest: ', true),
              { type: 'text', text: digestHash, marks: [{ type: 'code' }] },
              adfText(` · Generated ${nowIso.slice(0, 19)}Z by Clausura DealDesk (Deterministic Engine)`)
            ]
          }
        ]
      }
    ]
  };

  return { title, markdown, adf, digestHash };
}
