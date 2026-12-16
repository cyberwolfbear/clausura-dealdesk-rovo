import type { ClauseFlag, ClauseScanReport, PaymentTerms, ScannedClauseMatch } from './types';

interface ClauseRule {
  flag: ClauseFlag;
  label: string;
  policyCitation: string;
  riskPoints: number;
  fallbackClause: string;
  patterns: RegExp[];
  checkNegation?: boolean;
}

export interface SampleContractRider {
  id: string;
  title: string;
  subtitle: string;
  text: string;
}

const SAFE_CAP_PATTERNS: RegExp[] = [
  /shall\s+not\s+exceed\s+(?:twelve\s*\(12\)|12)\s+months?(?:\s+of)?\s+fees/gi,
  /aggregate\s+liability\s+(?:is\s+)?(?:capped|limited)\s+(?:at|to)\s+(?:twelve\s*\(12\)|12)\s+months?/gi,
  /liability\s+cap\s+of\s+(?:twelve\s*\(12\)|12)\s+months?(?:\s+of)?\s+fees/gi,
  /not\s+to\s+exceed\s+the\s+fees\s+paid\s+in\s+the\s+preceding\s+12\s+months/gi
];

const NEGATION_PREFIX_RE =
  /(?:neither\s+party\s+shall\s+be(?:\s+subject\s+to)?|shall\s+not\s+be(?:\s+subject\s+to)?|will\s+not\s+be(?:\s+subject\s+to)?|is\s+not(?:\s+subject\s+to)?|not\s+subject\s+to|no\s+obligation\s+for|excludes?\s+any|never)\s+$/i;

const CLAUSE_RULES: readonly ClauseRule[] = [
  {
    flag: 'UNCAPPED_LIABILITY',
    label: 'Uncapped Limitation of Liability',
    policyCitation: 'Legal Policy §4.1 (Cap >= 12mo Fees Required)',
    riskPoints: 28,
    fallbackClause:
      'Neither party’s aggregate cumulative liability arising out of or related to this Agreement shall exceed the total fees paid or payable by Customer in the twelve (12) months preceding the first incident giving rise to liability.',
    patterns: [
      /\bunlimited\s+(?:aggregate\s+|direct\s+|consequential\s+)?liability\b/gi,
      /\buncapped\s+(?:limitation\s+of\s+)?liability\b/gi,
      /\bno\s+cap\s+on\s+(?:vendor\s+|provider\s+)?liability\b/gi,
      /\bwithout\s+(?:any\s+)?limitation\s+of\s+liability\b/gi,
      /\bunlimited\s+consequential\s+damages\b/gi
    ],
    checkNegation: true
  },
  {
    flag: 'CUSTOM_INDEMNITY',
    label: 'Non-Standard IP / Regulatory Indemnity',
    policyCitation: 'Legal Policy §4.4 (Standard Mutual Indemnity)',
    riskPoints: 20,
    fallbackClause:
      'Provider will defend Customer against third-party claims alleging that the authorized use of the Service infringes a valid patent, copyright, or trademark, and pay resulting finally awarded damages, subject to standard notice and control conditions.',
    patterns: [
      /\bunilateral\s+indemnif(?:ication|y)\b/gi,
      /\bindemnify[^.]{0,60}regulatory\s+fines\b/gi,
      /\bbroad\s+IP\s+indemnif(?:ication|y)\b/gi,
      /\bcustom\s+indemnit(?:y|ies)\b/gi,
      /\bindemnify[^.]{0,50}all\s+third-party\s+claims\b/gi
    ],
    checkNegation: true
  },
  {
    flag: 'CUSTOM_DPA',
    label: 'Customer-Paper Data Processing Addendum',
    policyCitation: 'InfoSec Policy §2.2 (Sub-processor & Breach SLA)',
    riskPoints: 18,
    fallbackClause:
      'Personal Data shall be governed by Provider’s Standard Data Processing Addendum (incorporating EU SCCs), with 72-hour security incident notification and 30-day advance notice for sub-processor updates.',
    patterns: [
      /\bcustomer(?:'s|\u2019s)?\s+(?:standard\s+)?Data\s+Processing\s+Addendum\b/gi,
      /\bcustomer-paper\s+DPA\b/gi,
      /\bcustom\s+DPA\b/gi,
      /\b24-hour\s+(?:security\s+)?breach\s+notification\b/gi,
      /\bprior\s+written\s+approval\s+for\s+(?:all|any)\s+sub-processors?\b/gi
    ]
  },
  {
    flag: 'DATA_RESIDENCY_EU_ONLY',
    label: 'Strict EU-Only Data Residency Commitment',
    policyCitation: 'InfoSec Policy §3.1 (Regional Pinning Verification)',
    riskPoints: 12,
    fallbackClause:
      'Primary Customer Data storage will be pinned to the EU-Central (Frankfurt) region; global support metadata and telemetry remain subject to Standard Contractual Clauses.',
    patterns: [
      /\bEU-only\s+data\s+residency\b/gi,
      /\bstrictly\s+within\s+the\s+European\s+Union\b/gi,
      /\bsovereign\s+EU\s+hosting\b/gi,
      /\bno\s+cross-border\s+transfer\s+outside\s+the\s+(?:EU|EEA)\b/gi,
      /\bhosted\s+exclusively\s+in\s+(?:Frankfurt|the\s+EU|the\s+EEA)\b/gi
    ]
  },
  {
    flag: 'AUTO_RENEWAL_OPTOUT',
    label: 'Auto-Renewal Clause Removed',
    policyCitation: 'Commercial Policy §1.7 (Renewal Forecast Protection)',
    riskPoints: 8,
    fallbackClause:
      'This Subscription shall automatically renew for successive twelve (12) month terms unless either party provides written notice of non-renewal at least sixty (60) days prior to the end of the then-current term.',
    patterns: [
      /\bno\s+automatic\s+renewal\b/gi,
      /\bauto-?renewal\s+(?:is\s+)?(?:deleted|removed|waived)\b/gi,
      /\bopt-?out\s+of\s+auto-?renewal\b/gi,
      /\bshall\s+not\s+automatically\s+renew\b/gi
    ]
  },
  {
    flag: 'NON_STANDARD_SLA',
    label: 'Custom 99.99% Uptime SLA Credits',
    policyCitation: 'Finance & Legal Policy §5.2 (Service Credit Cap)',
    riskPoints: 10,
    fallbackClause:
      'Provider commits to 99.9% monthly uptime availability; service credits are capped at 10% of monthly recurring fees and constitute Customer’s sole and exclusive remedy for availability shortfalls.',
    patterns: [
      /\b99\.99%\s*(?:monthly\s+)?(?:uptime|availability|SLA)\b/gi,
      /\bfour\s+nines\s+(?:uptime|SLA)\b/gi,
      /\b(?:20|25|30)%\s+monthly\s+service\s+credit\b/gi,
      /\bnon-standard\s+SLA\b/gi,
      /\btermination\s+right\s+for\s+SLA\s+breach\b/gi
    ]
  }
];

export const SAMPLE_CONTRACT_RIDERS: readonly SampleContractRider[] = [
  {
    id: 'helios-uncapped',
    title: 'Helios Uncapped Liability Rider',
    subtitle: 'High-risk enterprise redline ($420k · 28% off · Net 90)',
    text:
      'Order Form Amendment — Helios BioLabs Global MSA. Annual Contract Value (ACV): $420,000 with a 28% discount off list price, payable Net 90 from invoice date. Section 9.2 is amended to grant Customer unlimited liability for data incidents and unilateral indemnification covering regulatory fines and all third-party claims. Section 11 incorporates Customer-paper DPA requiring 24-hour breach notification. Auto-renewal is deleted and Provider guarantees 99.99% monthly uptime with a 25% monthly service credit.'
  },
  {
    id: 'eu-sovereign-dpa',
    title: 'EU Sovereign DPA',
    subtitle: 'Frankfurt residency & InfoSec trigger ($185k · 18% off · Net 60)',
    text:
      'Data Protection Addendum — NordCloud Banking AG. Commercial schedule: $185,000 ACV, 18% discount, Net 60 payment terms. All production and backup workloads require EU-only data residency hosted exclusively in Frankfurt with no cross-border transfer outside the EEA. Customer requires prior written approval for all sub-processors under this custom DPA. Aggregate liability shall not exceed 12 months of fees paid.'
  },
  {
    id: 'clean-standard-msa',
    title: 'Clean Standard MSA',
    subtitle: 'Negation-safe standard paper ($95k · 10% off · Net 30)',
    text:
      'Standard Master Subscription Agreement — Acme Precision Systems. Annual Contract Value: $95,000 with 10% discount, payable Net 30. Section 9.1: Neither party shall be subject to unlimited liability; aggregate liability shall not exceed 12 months of fees paid in the preceding period. Provider standard mutual indemnification, standard DPA, and 99.9% uptime SLA apply.'
  }
];

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function extractCommercialTerms(text: string): {
  detectedAcvUsd?: number;
  detectedDiscountPercent?: number;
  detectedPaymentTerms?: PaymentTerms;
} {
  const result: {
    detectedAcvUsd?: number;
    detectedDiscountPercent?: number;
    detectedPaymentTerms?: PaymentTerms;
  } = {};

  const acvMatch =
    /(?:ACV|Annual\s+Contract\s+Value|USD|\$)[\s:]*\$?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|K|m|M)?/.exec(
      text
    );
  if (acvMatch && acvMatch[1]) {
    const base = Number(acvMatch[1].replace(/,/g, ''));
    const unit = acvMatch[2]?.toLowerCase();
    const mult = unit === 'm' ? 1_000_000 : unit === 'k' ? 1_000 : 1;
    const computed = Math.round(base * mult);
    if (Number.isFinite(computed) && computed >= 1_000 && computed <= 100_000_000) {
      result.detectedAcvUsd = computed;
    }
  }

  const discMatch =
    /(?:(\d{1,2}(?:\.\d+)?)\s*%\s*(?:discount|off\s+list)|discount\s+of\s+(\d{1,2}(?:\.\d+)?)\s*%)/i.exec(
      text
    );
  const discRaw = discMatch?.[1] ?? discMatch?.[2];
  if (discRaw) {
    const pct = Number(discRaw);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
      result.detectedDiscountPercent = pct;
    }
  }

  if (/\bnet[\s-]*90\b/i.test(text)) {
    result.detectedPaymentTerms = 'NET_90';
  } else if (/\bnet[\s-]*60\b/i.test(text)) {
    result.detectedPaymentTerms = 'NET_60';
  } else if (/\bnet[\s-]*30\b/i.test(text)) {
    result.detectedPaymentTerms = 'NET_30';
  }

  return result;
}

export function scanContractRedlines(text: string): ClauseScanReport {
  const t0 = nowMs();
  const safeMentions: string[] = [];

  for (const safeRe of SAFE_CAP_PATTERNS) {
    safeRe.lastIndex = 0;
    let m = safeRe.exec(text);
    while (m) {
      safeMentions.push(m[0].trim());
      m = safeRe.exec(text);
    }
  }

  const rawMatches: ScannedClauseMatch[] = [];

  for (const rule of CLAUSE_RULES) {
    for (const pattern of rule.patterns) {
      pattern.lastIndex = 0;
      let m = pattern.exec(text);
      while (m) {
        const start = m.index;
        const end = start + m[0].length;
        const prefix = text.slice(Math.max(0, start - 48), start);
        if (rule.checkNegation && NEGATION_PREFIX_RE.test(prefix)) {
          safeMentions.push(`${prefix.trim().slice(-24)} ${m[0]}`.trim());
        } else {
          rawMatches.push({
            flag: rule.flag,
            label: rule.label,
            start,
            end,
            matchedText: m[0],
            policyCitation: rule.policyCitation,
            fallbackClause: rule.fallbackClause,
            riskPoints: rule.riskPoints
          });
        }
        m = pattern.exec(text);
      }
    }
  }

  rawMatches.sort((a, b) => a.start - b.start || b.end - a.end);

  const matches: ScannedClauseMatch[] = [];
  let lastEnd = -1;
  for (const item of rawMatches) {
    if (item.start >= lastEnd) {
      matches.push(item);
      lastEnd = item.end;
    }
  }

  const detectedFlags: ClauseFlag[] = [];
  const seenFlags = new Set<ClauseFlag>();
  for (const item of matches) {
    if (!seenFlags.has(item.flag)) {
      seenFlags.add(item.flag);
      detectedFlags.push(item.flag);
    }
  }

  const commercial = extractCommercialTerms(text);
  const computeMs = Number(Math.max(0.05, nowMs() - t0).toFixed(2));

  return {
    text,
    matches,
    detectedFlags,
    ...(commercial.detectedAcvUsd !== undefined
      ? { detectedAcvUsd: commercial.detectedAcvUsd }
      : {}),
    ...(commercial.detectedDiscountPercent !== undefined
      ? { detectedDiscountPercent: commercial.detectedDiscountPercent }
      : {}),
    ...(commercial.detectedPaymentTerms !== undefined
      ? { detectedPaymentTerms: commercial.detectedPaymentTerms }
      : {}),
    safeMentions: Array.from(new Set(safeMentions)),
    computeMs
  };
}
