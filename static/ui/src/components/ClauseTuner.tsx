import type { ClauseFlag, EnrichedDeal, PaymentTerms } from '../types';

interface ClauseTunerProps {
  item: EnrichedDeal;
  busy: boolean;
  onUpdateTerms: (
    dealId: string,
    updates: {
      discountPercent?: number;
      paymentTerms?: PaymentTerms;
      clauseFlags?: ClauseFlag[];
    }
  ) => Promise<void>;
}

const ALL_CLAUSES: Array<{ flag: ClauseFlag; label: string; pts: number }> = [
  { flag: 'UNCAPPED_LIABILITY', label: 'Uncapped Liability', pts: 28 },
  { flag: 'CUSTOM_INDEMNITY', label: 'Custom IP/Reg Indemnity', pts: 20 },
  { flag: 'CUSTOM_DPA', label: 'Customer-Paper DPA', pts: 18 },
  { flag: 'DATA_RESIDENCY_EU_ONLY', label: 'EU-Only Data Residency', pts: 12 },
  { flag: 'NON_STANDARD_SLA', label: '99.99% Custom SLA Credits', pts: 10 },
  { flag: 'AUTO_RENEWAL_OPTOUT', label: 'Auto-Renewal Opt-Out', pts: 8 }
];

const PRESET_DISCOUNTS = [
  { value: 10, label: '10% (Standard)' },
  { value: 16, label: '16% (Finance Gate)' },
  { value: 18, label: '18% (Finance Gate)' },
  { value: 22, label: '22% (Elevated Finance)' },
  { value: 28, label: '28% (VP Deal Desk)' },
  { value: 35, label: '35% (Executive Deep)' }
];

export function ClauseTuner({ item, busy, onUpdateTerms }: ClauseTunerProps) {
  const { deal, risk, dag } = item;
  const locked = dag.verdict !== 'IN_REVIEW';
  const hasPresetDiscount = PRESET_DISCOUNTS.some((p) => p.value === deal.discountPercent);

  async function toggleClause(flag: ClauseFlag) {
    const exists = deal.clauseFlags.includes(flag);
    const nextFlags = exists
      ? deal.clauseFlags.filter((f) => f !== flag)
      : [...deal.clauseFlags, flag];
    await onUpdateTerms(deal.id, { clauseFlags: nextFlags });
  }

  return (
    <section className="brief-card">
      <div className="brief-header">
        <div>
          <p className="kicker">DETERMINISTIC CLAUSE &amp; DISCOUNT RISK MATRIX</p>
          <h3 className="editorial-heading">Commercial Terms &amp; Legal Redlines</h3>
        </div>
        <span className={`badge risk-${risk.band.toLowerCase()}`}>
          {risk.band} · {risk.score}/100
        </span>
      </div>

      <div className="terms-grid">
        <div className="term-box">
          <span className="term-label">Annual Contract Value</span>
          <strong className="term-val">${deal.acvUsd.toLocaleString('en-US')}</strong>
          <span className="term-sub">{deal.termMonths} months · {deal.segment.replace('_', ' ')}</span>
        </div>
        <div className="term-box">
          <label className="term-label" htmlFor="discount-select">
            Discount Tier
          </label>
          <select
            id="discount-select"
            value={deal.discountPercent}
            disabled={busy || locked}
            onChange={(e) =>
              void onUpdateTerms(deal.id, { discountPercent: Number(e.target.value) })
            }
          >
            {!hasPresetDiscount ? (
              <option value={deal.discountPercent}>{deal.discountPercent}% (Custom)</option>
            ) : null}
            {PRESET_DISCOUNTS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="term-box">
          <label className="term-label" htmlFor="payment-select">
            Payment Terms
          </label>
          <select
            id="payment-select"
            value={deal.paymentTerms}
            disabled={busy || locked}
            onChange={(e) =>
              void onUpdateTerms(deal.id, { paymentTerms: e.target.value as PaymentTerms })
            }
          >
            <option value="NET_30">NET 30 (Standard)</option>
            <option value="NET_60">NET 60 (+7 pts)</option>
            <option value="NET_90">NET 90 (+14 pts)</option>
          </select>
        </div>
      </div>

      <div className="clause-section">
        <p className="term-label">Non-Standard Clause Redlines (revising terms resets approvals)</p>
        <div className="clause-grid">
          {ALL_CLAUSES.map((c) => {
            const active = deal.clauseFlags.includes(c.flag);
            return (
              <button
                key={c.flag}
                type="button"
                className={`clause-pill ${active ? 'active' : ''}`}
                disabled={busy || locked}
                onClick={() => void toggleClause(c.flag)}
              >
                <span>{c.label}</span>
                <span className="pts-badge">+{c.pts}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
