import type {
  ClauseFlag,
  DealRecord,
  PaymentTerms,
  RiskAssessment,
  RiskBand,
  RiskFactorBreakdown
} from './types';

const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;

export const VALID_PAYMENT_TERMS: ReadonlySet<string> = new Set<PaymentTerms>([
  'NET_30',
  'NET_60',
  'NET_90'
]);

export const VALID_CLAUSE_FLAGS: ReadonlySet<string> = new Set<ClauseFlag>([
  'UNCAPPED_LIABILITY',
  'CUSTOM_INDEMNITY',
  'CUSTOM_DPA',
  'DATA_RESIDENCY_EU_ONLY',
  'AUTO_RENEWAL_OPTOUT',
  'NON_STANDARD_SLA'
]);

export function isValidIsoTimestamp(value: string): boolean {
  const trimmed = value.trim();
  const match = ISO_TIMESTAMP_RE.exec(trimmed);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return false;
  }
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return false;
  }
  return Number.isFinite(Date.parse(trimmed));
}

const CLAUSE_WEIGHTS: Record<
  ClauseFlag,
  { label: string; points: number; policyTrigger: string }
> = {
  UNCAPPED_LIABILITY: {
    label: 'Uncapped Limitation of Liability',
    points: 28,
    policyTrigger: 'Legal Policy §4.1 (Cap >= 12mo Fees Required)'
  },
  CUSTOM_INDEMNITY: {
    label: 'Non-Standard IP / Regulatory Indemnity',
    points: 20,
    policyTrigger: 'Legal Policy §4.4 (Standard Mutual Indemnity)'
  },
  CUSTOM_DPA: {
    label: 'Customer-Paper Data Processing Addendum',
    points: 18,
    policyTrigger: 'InfoSec Policy §2.2 (Sub-processor & Breach SLA)'
  },
  DATA_RESIDENCY_EU_ONLY: {
    label: 'Strict EU-Only Data Residency Commitment',
    points: 12,
    policyTrigger: 'InfoSec Policy §3.1 (Regional Pinning Verification)'
  },
  AUTO_RENEWAL_OPTOUT: {
    label: 'Auto-Renewal Clause Removed',
    points: 8,
    policyTrigger: 'Commercial Policy §1.7 (Renewal Forecast Protection)'
  },
  NON_STANDARD_SLA: {
    label: 'Custom 99.99% Uptime SLA Credits',
    points: 10,
    policyTrigger: 'Finance & Legal Policy §5.2 (Service Credit Cap)'
  }
};

export function sanitizeAcvUsd(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.min(100_000_000, Math.round(value));
}

export function sanitizeDiscountPercent(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.min(100, Number(value.toFixed(2)));
}

export function getValidClauseFlags(flags: readonly ClauseFlag[]): ClauseFlag[] {
  const unique: ClauseFlag[] = [];
  const seen = new Set<string>();
  for (const flag of flags) {
    if (VALID_CLAUSE_FLAGS.has(flag) && !seen.has(flag)) {
      seen.add(flag);
      unique.push(flag);
    }
  }
  return unique;
}

export function evaluateDealRisk(deal: DealRecord): RiskAssessment {
  const factors: RiskFactorBreakdown[] = [];
  const acvUsd = sanitizeAcvUsd(deal.acvUsd);
  const discountPercent = sanitizeDiscountPercent(deal.discountPercent);

  if (acvUsd >= 250_000) {
    factors.push({
      code: 'ACV_STRATEGIC',
      label: `Strategic ACV ($${acvUsd.toLocaleString('en-US')})`,
      points: 18,
      policyTrigger: 'Commercial Tier >= $250k requires Executive Deal Desk'
    });
  } else if (acvUsd >= 100_000) {
    factors.push({
      code: 'ACV_ENTERPRISE',
      label: `Enterprise ACV ($${acvUsd.toLocaleString('en-US')})`,
      points: 10,
      policyTrigger: 'Commercial Tier >= $100k requires Finance review'
    });
  }

  if (discountPercent > 25) {
    factors.push({
      code: 'DISCOUNT_EXECUTIVE',
      label: `Deep Discount (${discountPercent}%)`,
      points: 22,
      policyTrigger: 'Discount > 25% requires Finance + VP Deal Desk sign-off'
    });
  } else if (discountPercent > 15) {
    factors.push({
      code: 'DISCOUNT_FINANCE',
      label: `Elevated Discount (${discountPercent}%)`,
      points: 12,
      policyTrigger: 'Discount > 15% requires Finance margin approval'
    });
  }

  if (deal.paymentTerms === 'NET_90') {
    factors.push({
      code: 'TERMS_NET_90',
      label: 'Extended Payment Terms (Net 90)',
      points: 14,
      policyTrigger: 'Working Capital Policy (Net > 30 requires Finance)'
    });
  } else if (deal.paymentTerms === 'NET_60') {
    factors.push({
      code: 'TERMS_NET_60',
      label: 'Extended Payment Terms (Net 60)',
      points: 7,
      policyTrigger: 'Working Capital Policy (Net 60 Finance review)'
    });
  }

  const uniqueFlags = getValidClauseFlags(deal.clauseFlags);
  for (const flag of uniqueFlags) {
    const spec = CLAUSE_WEIGHTS[flag];
    if (spec) {
      factors.push({
        code: flag,
        label: spec.label,
        points: spec.points,
        policyTrigger: spec.policyTrigger
      });
    }
  }

  factors.sort((a, b) => b.points - a.points || a.code.localeCompare(b.code));

  const rawSum = factors.reduce((acc, item) => acc + item.points, 0);
  const score = Math.max(0, Math.min(100, rawSum));
  const band: RiskBand =
    score >= 75 ? 'CRITICAL' : score >= 50 ? 'ELEVATED' : score >= 25 ? 'MODERATE' : 'LOW';

  return { score, band, factors };
}
