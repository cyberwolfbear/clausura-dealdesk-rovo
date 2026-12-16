import { evaluateApprovalDag } from './approvalDag';
import {
  evaluateDealRisk,
  getValidClauseFlags,
  sanitizeAcvUsd,
  sanitizeDiscountPercent
} from './riskEngine';
import type {
  ClauseFlag,
  CounterOfferOption,
  CounterOfferPlaybookLabel,
  DealRecord,
  DepartmentGate,
  ParetoOptimizationReport,
  PaymentTerms
} from './types';

const TERM_DAYS: Record<PaymentTerms, number> = {
  NET_30: 30,
  NET_60: 60,
  NET_90: 90
};

const ALL_PAYMENT_TERMS: readonly PaymentTerms[] = ['NET_30', 'NET_60', 'NET_90'];

const CLAUSE_FRICTION: Record<ClauseFlag, number> = {
  UNCAPPED_LIABILITY: 24,
  CUSTOM_INDEMNITY: 18,
  CUSTOM_DPA: 16,
  DATA_RESIDENCY_EU_ONLY: 22,
  AUTO_RENEWAL_OPTOUT: 7,
  NON_STANDARD_SLA: 9
};

const CLAUSE_SHORT: Record<ClauseFlag, string> = {
  UNCAPPED_LIABILITY: '12mo liability cap',
  CUSTOM_INDEMNITY: 'standard indemnity',
  CUSTOM_DPA: 'standard DPA',
  DATA_RESIDENCY_EU_ONLY: 'multi-region residency',
  AUTO_RENEWAL_OPTOUT: 'auto-renewal',
  NON_STANDARD_SLA: 'standard SLA'
};

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function buildDiscountLattice(currentDiscount: number): number[] {
  const candidates = [currentDiscount, 25, 15, 0];
  const unique: number[] = [];
  for (const val of candidates) {
    if (val <= currentDiscount && !unique.includes(val)) {
      unique.push(val);
    }
  }
  return unique.sort((a, b) => b - a).slice(0, 4);
}

function buildPaymentLattice(currentTerms: PaymentTerms): PaymentTerms[] {
  const currentDays = TERM_DAYS[currentTerms];
  return ALL_PAYMENT_TERMS.filter((t) => TERM_DAYS[t] <= currentDays);
}

function dominates(a: CounterOfferOption, b: CounterOfferOption): boolean {
  const noWorse =
    a.frictionScore <= b.frictionScore &&
    a.criticalPathHoursSaved >= b.criticalPathHoursSaved &&
    a.riskDelta >= b.riskDelta &&
    a.economicYieldUsd >= b.economicYieldUsd;
  if (!noWorse) {
    return false;
  }
  return (
    a.frictionScore < b.frictionScore ||
    a.criticalPathHoursSaved > b.criticalPathHoursSaved ||
    a.riskDelta > b.riskDelta ||
    a.economicYieldUsd > b.economicYieldUsd
  );
}

function buildOptionSummary(
  deal: DealRecord,
  discountPercent: number,
  paymentTerms: PaymentTerms,
  removedFlags: readonly ClauseFlag[]
): string {
  const actions: string[] = [];
  if (discountPercent < deal.discountPercent) {
    actions.push(`trim discount to ${discountPercent}%`);
  }
  if (paymentTerms !== deal.paymentTerms) {
    actions.push(`move to ${paymentTerms.replace('_', ' ')}`);
  }
  if (removedFlags.length > 0) {
    const names = removedFlags.map((f) => CLAUSE_SHORT[f]);
    actions.push(`revert to ${names.join(' + ')}`);
  }
  return actions.length > 0 ? actions.join('; ') : 'Keep current terms';
}

export function optimizeDealCounterOffers(deal: DealRecord): ParetoOptimizationReport {
  const t0 = nowMs();
  const acvUsd = sanitizeAcvUsd(deal.acvUsd);
  const currentDiscount = sanitizeDiscountPercent(deal.discountPercent);
  const activeFlags = getValidClauseFlags(deal.clauseFlags);

  const baselineFreshDeal: DealRecord = {
    ...deal,
    acvUsd,
    discountPercent: currentDiscount,
    clauseFlags: activeFlags,
    decisions: []
  };
  const baselineRisk = evaluateDealRisk(baselineFreshDeal);
  const baselineDag = evaluateApprovalDag(baselineFreshDeal, deal.submittedAt);
  const baselineGates = baselineDag.gates.map((g) => g.department);
  const baselineCp = baselineDag.criticalPathRemainingHours;

  const discountSteps = buildDiscountLattice(currentDiscount);
  const paymentSteps = buildPaymentLattice(deal.paymentTerms);
  const subsetCount = 1 << activeFlags.length;

  const candidates: CounterOfferOption[] = [];
  let statesEvaluated = 0;

  for (const discount of discountSteps) {
    for (const paymentTerms of paymentSteps) {
      for (let mask = 0; mask < subsetCount; mask += 1) {
        statesEvaluated += 1;
        const keptFlags: ClauseFlag[] = [];
        const removedFlags: ClauseFlag[] = [];
        for (let bit = 0; bit < activeFlags.length; bit += 1) {
          const flag = activeFlags[bit];
          if (!flag) {
            continue;
          }
          if ((mask & (1 << bit)) !== 0) {
            keptFlags.push(flag);
          } else {
            removedFlags.push(flag);
          }
        }

        const isBaseline =
          discount === currentDiscount &&
          paymentTerms === deal.paymentTerms &&
          removedFlags.length === 0;
        if (isBaseline) {
          continue;
        }

        const candidateDeal: DealRecord = {
          ...baselineFreshDeal,
          discountPercent: discount,
          paymentTerms,
          clauseFlags: keptFlags
        };
        const candRisk = evaluateDealRisk(candidateDeal);
        const candDag = evaluateApprovalDag(candidateDeal, deal.submittedAt);
        const remainingGates = candDag.gates.map((g) => g.department);
        const remainingSet = new Set<DepartmentGate>(remainingGates);
        const eliminatedGates = baselineGates.filter((g) => !remainingSet.has(g));

        const riskDelta = Math.max(0, baselineRisk.score - candRisk.score);
        const criticalPathHoursSaved = Math.max(
          0,
          Number((baselineCp - candDag.criticalPathRemainingHours).toFixed(1))
        );

        const discountRecapture = acvUsd * ((currentDiscount - discount) / 100);
        const carryDaysSaved = TERM_DAYS[deal.paymentTerms] - TERM_DAYS[paymentTerms];
        const waccSavings = acvUsd * 0.08 * (carryDaysSaved / 365);
        const economicYieldUsd = Math.max(0, Math.round(discountRecapture + waccSavings));

        if (
          riskDelta === 0 &&
          criticalPathHoursSaved === 0 &&
          economicYieldUsd === 0 &&
          eliminatedGates.length === 0
        ) {
          continue;
        }

        const discountFriction = (currentDiscount - discount) * 1.6;
        const termFriction = (carryDaysSaved / 30) * 10;
        const clauseFriction = removedFlags.reduce((acc, f) => acc + CLAUSE_FRICTION[f], 0);
        const frictionScore = Number((discountFriction + termFriction + clauseFriction).toFixed(1));

        candidates.push({
          id: `opt-${discount}-${paymentTerms}-${mask}`,
          label: 'Pareto Frontier',
          discountPercent: discount,
          paymentTerms,
          clauseFlags: keptFlags,
          removedFlags,
          riskScore: candRisk.score,
          riskDelta,
          eliminatedGates,
          remainingGates,
          criticalPathHoursSaved,
          projectedCriticalPathHours: candDag.criticalPathRemainingHours,
          economicYieldUsd,
          frictionScore,
          summary: buildOptionSummary(baselineFreshDeal, discount, paymentTerms, removedFlags)
        });
      }
    }
  }

  const frontier: CounterOfferOption[] = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i];
    if (!cand) {
      continue;
    }
    let isDominated = false;
    for (let j = 0; j < candidates.length; j += 1) {
      if (i === j) {
        continue;
      }
      const other = candidates[j];
      if (other && dominates(other, cand)) {
        isDominated = true;
        break;
      }
    }
    if (!isDominated) {
      frontier.push(cand);
    }
  }

  frontier.sort(
    (a, b) =>
      a.frictionScore - b.frictionScore ||
      b.criticalPathHoursSaved - a.criticalPathHoursSaved ||
      b.riskDelta - a.riskDelta
  );

  const playbooks: CounterOfferOption[] = [];
  const usedIds = new Set<string>();

  function pickPlaybook(
    label: CounterOfferPlaybookLabel,
    pool: CounterOfferOption[],
    comparator: (a: CounterOfferOption, b: CounterOfferOption) => number
  ) {
    const sorted = [...pool].sort(comparator);
    const chosen = sorted.find((o) => !usedIds.has(o.id)) ?? sorted[0];
    if (chosen && !usedIds.has(chosen.id)) {
      usedIds.add(chosen.id);
      chosen.label = label;
      playbooks.push(chosen);
    }
  }

  if (frontier.length > 0) {
    pickPlaybook(
      'Fastest to Signature',
      frontier,
      (a, b) =>
        b.criticalPathHoursSaved - a.criticalPathHoursSaved ||
        b.eliminatedGates.length - a.eliminatedGates.length ||
        a.frictionScore - b.frictionScore
    );

    const vpBypassPool = frontier.filter((o) => o.eliminatedGates.includes('VP_DEAL_DESK'));
    if (vpBypassPool.length > 0) {
      pickPlaybook(
        'Bypass VP Deal Desk',
        vpBypassPool,
        (a, b) =>
          a.frictionScore - b.frictionScore ||
          b.criticalPathHoursSaved - a.criticalPathHoursSaved
      );
    }

    const marginPool = frontier.filter((o) => o.economicYieldUsd > 0);
    if (marginPool.length > 0) {
      pickPlaybook(
        'Max Margin Preservation',
        marginPool,
        (a, b) =>
          b.economicYieldUsd - a.economicYieldUsd || a.frictionScore - b.frictionScore
      );
    }
  }

  const computeMs = Number(Math.max(0.05, nowMs() - t0).toFixed(2));

  return {
    baselineRiskScore: baselineRisk.score,
    baselineCriticalPathHours: baselineCp,
    baselineGates,
    statesEvaluated,
    computeMs,
    playbooks,
    frontier
  };
}
