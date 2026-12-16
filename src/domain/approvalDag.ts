import {
  evaluateDealRisk,
  getValidClauseFlags,
  isValidIsoTimestamp,
  sanitizeAcvUsd,
  sanitizeDiscountPercent
} from './riskEngine';
import type {
  ApprovalDagReport,
  ApprovalGateNode,
  DealRecord,
  DealVerdict,
  DepartmentGate,
  GateDecision,
  GateState,
  SlaStatus
} from './types';

export const DEPARTMENT_ORDER: readonly DepartmentGate[] = [
  'SALES_OPS',
  'FINANCE',
  'LEGAL',
  'INFOSEC',
  'VP_DEAL_DESK'
];

export const GATE_DURATION_HOURS: Record<DepartmentGate, number> = {
  SALES_OPS: 4,
  FINANCE: 12,
  LEGAL: 24,
  INFOSEC: 18,
  VP_DEAL_DESK: 8
};

const DEPARTMENT_LABELS: Record<DepartmentGate, string> = {
  SALES_OPS: 'Sales Operations',
  FINANCE: 'Finance & Margin',
  LEGAL: 'Commercial Legal',
  INFOSEC: 'InfoSec & Privacy',
  VP_DEAL_DESK: 'VP Deal Desk'
};

function computeRequiredGates(deal: DealRecord, riskScore: number): Map<DepartmentGate, string> {
  const required = new Map<DepartmentGate, string>();
  const acvUsd = sanitizeAcvUsd(deal.acvUsd);
  const discountPercent = sanitizeDiscountPercent(deal.discountPercent);
  const validFlags = getValidClauseFlags(deal.clauseFlags);

  required.set('SALES_OPS', 'Mandatory intake & quote hygiene verification');

  if (
    discountPercent > 15 ||
    acvUsd >= 100_000 ||
    deal.paymentTerms === 'NET_60' ||
    deal.paymentTerms === 'NET_90'
  ) {
    required.set(
      'FINANCE',
      `Triggered by ACV ($${acvUsd.toLocaleString('en-US')}), ${discountPercent}% discount, or ${deal.paymentTerms}`
    );
  }

  if (validFlags.length > 0 || riskScore >= 35) {
    required.set(
      'LEGAL',
      validFlags.length > 0
        ? `Triggered by ${validFlags.length} non-standard clause redline(s)`
        : `Triggered by commercial risk score (${riskScore}/100 >= 35)`
    );
  }

  if (validFlags.includes('CUSTOM_DPA') || validFlags.includes('DATA_RESIDENCY_EU_ONLY')) {
    required.set('INFOSEC', 'Triggered by custom DPA or EU-only data residency commitment');
  }

  if (riskScore >= 70 || acvUsd >= 250_000 || discountPercent > 25) {
    required.set(
      'VP_DEAL_DESK',
      `Executive join gate triggered (risk ${riskScore}, ACV $${acvUsd.toLocaleString('en-US')}, discount ${discountPercent}%)`
    );
  }

  return required;
}

export function evaluateApprovalDag(
  deal: DealRecord,
  nowIso: string = new Date().toISOString()
): ApprovalDagReport {
  const risk = evaluateDealRisk(deal);
  const requiredMap = computeRequiredGates(deal, risk.score);

  const latestByDept = new Map<DepartmentGate, GateDecision>();
  for (const decision of deal.decisions) {
    latestByDept.set(decision.department, decision);
  }

  const middleGates: DepartmentGate[] = (['FINANCE', 'LEGAL', 'INFOSEC'] as const).filter((d) =>
    requiredMap.has(d)
  );

  const gates: ApprovalGateNode[] = [];
  for (const dept of DEPARTMENT_ORDER) {
    const triggerReason = requiredMap.get(dept);
    if (!triggerReason) {
      continue;
    }
    let dependencies: DepartmentGate[] = [];
    if (dept === 'FINANCE' || dept === 'LEGAL' || dept === 'INFOSEC') {
      dependencies = ['SALES_OPS'];
    } else if (dept === 'VP_DEAL_DESK') {
      dependencies = middleGates.length > 0 ? [...middleGates] : ['SALES_OPS'];
    }

    const existing = latestByDept.get(dept);
    let state: GateState;
    if (existing) {
      state = existing.decision;
    } else {
      const allDepsApproved = dependencies.every(
        (dep) => latestByDept.get(dep)?.decision === 'APPROVED'
      );
      state = allDepsApproved ? 'READY' : 'LOCKED';
    }

    const durationHours = state === 'APPROVED' ? 0 : GATE_DURATION_HOURS[dept];

    const node: ApprovalGateNode = {
      department: dept,
      label: DEPARTMENT_LABELS[dept],
      required: true,
      dependencies,
      state,
      triggerReason,
      durationHours,
      esHours: 0,
      efHours: 0,
      lsHours: 0,
      lfHours: 0,
      slackHours: 0,
      isCriticalPath: false
    };
    if (existing) {
      node.decision = existing;
    }
    gates.push(node);
  }

  const efByDept = new Map<DepartmentGate, number>();
  const successors = new Map<DepartmentGate, DepartmentGate[]>();
  for (const g of gates) {
    successors.set(g.department, []);
  }

  let makespan = 0;
  for (const g of gates) {
    let es = 0;
    for (const dep of g.dependencies) {
      const depEf = efByDept.get(dep) ?? 0;
      if (depEf > es) {
        es = depEf;
      }
      const list = successors.get(dep);
      if (list) {
        list.push(g.department);
      }
    }
    g.esHours = es;
    g.efHours = es + g.durationHours;
    efByDept.set(g.department, g.efHours);
    if (g.efHours > makespan) {
      makespan = g.efHours;
    }
  }

  const lsByDept = new Map<DepartmentGate, number>();
  for (let i = gates.length - 1; i >= 0; i -= 1) {
    const g = gates[i];
    if (!g) {
      continue;
    }
    const succs = successors.get(g.department) ?? [];
    let lf = makespan;
    if (succs.length > 0) {
      lf = Number.POSITIVE_INFINITY;
      for (const s of succs) {
        const sLs = lsByDept.get(s) ?? makespan;
        if (sLs < lf) {
          lf = sLs;
        }
      }
    }
    g.lfHours = lf;
    g.lsHours = lf - g.durationHours;
    g.slackHours = Math.max(0, Number((g.lsHours - g.esHours).toFixed(1)));
    g.isCriticalPath = g.durationHours > 0 && g.slackHours === 0 && makespan > 0;
    lsByDept.set(g.department, g.lsHours);
  }

  const anyRejected = gates.some((g) => g.state === 'REJECTED');
  const allApproved = gates.length > 0 && gates.every((g) => g.state === 'APPROVED');
  const verdict: DealVerdict = anyRejected
    ? 'BLOCKED_REJECTED'
    : allApproved
      ? 'APPROVED_FOR_SIGNATURE'
      : 'IN_REVIEW';

  const readyGates = anyRejected
    ? []
    : gates.filter((g) => g.state === 'READY').map((g) => g.department);
  const completedCount = gates.filter((g) => g.state === 'APPROVED').length;
  const requiredCount = gates.length;

  const safeTargetHours =
    Number.isFinite(deal.slaTargetHours) && deal.slaTargetHours > 0
      ? Math.min(720, deal.slaTargetHours)
      : 48;
  const timestampsValid = isValidIsoTimestamp(deal.submittedAt) && isValidIsoTimestamp(nowIso);
  const elapsedHours = timestampsValid
    ? Math.max(0, Number(((Date.parse(nowIso) - Date.parse(deal.submittedAt)) / 3_600_000).toFixed(1)))
    : 0;
  const remainingHours = Number((safeTargetHours - elapsedHours).toFixed(1));
  const criticalPathRemainingHours = verdict === 'IN_REVIEW' ? makespan : 0;
  const projectedSlaBreachHours =
    verdict === 'IN_REVIEW'
      ? Math.max(0, Number((elapsedHours + criticalPathRemainingHours - safeTargetHours).toFixed(1)))
      : 0;

  let slaStatus: SlaStatus = 'ON_TRACK';
  if (verdict === 'IN_REVIEW') {
    if (remainingHours <= 0) {
      slaStatus = 'BREACHED';
    } else if (remainingHours <= safeTargetHours * 0.25) {
      slaStatus = 'AT_RISK';
    }
  }

  return {
    verdict,
    gates,
    readyGates,
    completedCount,
    requiredCount,
    slaStatus,
    elapsedHours,
    remainingHours,
    criticalPathRemainingHours,
    projectedSlaBreachHours
  };
}

export function applyGateDecision(
  deal: DealRecord,
  decision: GateDecision
): { ok: true; deal: DealRecord; dag: ApprovalDagReport } | { ok: false; error: string } {
  if (decision.decision !== 'APPROVED' && decision.decision !== 'REJECTED') {
    return { ok: false, error: 'Decision must be APPROVED or REJECTED.' };
  }
  if (!decision.actorId.trim() || decision.actorName.trim().length < 2) {
    return { ok: false, error: 'Valid approver actorId and actorName (>=2 chars) are required.' };
  }
  if (!isValidIsoTimestamp(decision.decidedAt)) {
    return { ok: false, error: 'Decision timestamp must be a valid ISO-8601 timestamp.' };
  }
  if (decision.rationale.trim().length < 5) {
    return { ok: false, error: 'Approval or rejection rationale must be at least 5 characters.' };
  }
  const currentDag = evaluateApprovalDag(deal, decision.decidedAt);
  if (currentDag.verdict === 'BLOCKED_REJECTED') {
    return { ok: false, error: 'Deal is already blocked by a REJECTED gate.' };
  }
  if (currentDag.verdict === 'APPROVED_FOR_SIGNATURE') {
    return { ok: false, error: 'Deal is already fully approved for signature.' };
  }
  const targetNode = currentDag.gates.find((g) => g.department === decision.department);
  if (!targetNode) {
    return { ok: false, error: `Gate ${decision.department} is not required for ${deal.id}.` };
  }
  if (targetNode.state === 'LOCKED') {
    return {
      ok: false,
      error: `Gate ${decision.department} is LOCKED until upstream dependencies (${targetNode.dependencies.join(', ')}) are APPROVED.`
    };
  }
  if (targetNode.state === 'APPROVED' || targetNode.state === 'REJECTED') {
    return { ok: false, error: `Gate ${decision.department} already recorded as ${targetNode.state}.` };
  }

  const nextDeal: DealRecord = {
    ...deal,
    decisions: [
      ...deal.decisions,
      {
        ...decision,
        actorId: decision.actorId.trim(),
        actorName: decision.actorName.trim(),
        rationale: decision.rationale.trim()
      }
    ],
    updatedAt: decision.decidedAt
  };

  return {
    ok: true,
    deal: nextDeal,
    dag: evaluateApprovalDag(nextDeal, decision.decidedAt)
  };
}
