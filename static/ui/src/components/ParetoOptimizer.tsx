import { useMemo, useState } from 'react';
import { optimizeDealCounterOffers } from '../../../../src/domain/dealOptimizer';
import type { CounterOfferOption, EnrichedDeal } from '../types';

interface ParetoOptimizerProps {
  item: EnrichedDeal;
  busy: boolean;
  previewOffer: CounterOfferOption | null;
  onPreviewCounterOffer: (option: CounterOfferOption | null) => void;
  onApplyCounterOffer: (option: CounterOfferOption) => Promise<void>;
}

const PLOT_W = 540;
const PLOT_H = 220;
const PAD_L = 48;
const PAD_R = 24;
const PAD_T = 22;
const PAD_B = 36;

export function ParetoOptimizer({
  item,
  busy,
  previewOffer,
  onPreviewCounterOffer,
  onApplyCounterOffer
}: ParetoOptimizerProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const report = useMemo(() => optimizeDealCounterOffers(item.deal), [item.deal]);
  const locked = item.dag.verdict !== 'IN_REVIEW';

  const maxFriction = useMemo(() => {
    const m = Math.max(10, ...report.frontier.map((o) => o.frictionScore));
    return Math.ceil(m / 10) * 10;
  }, [report.frontier]);

  const useHoursAxis = useMemo(
    () => report.frontier.some((o) => o.criticalPathHoursSaved > 0),
    [report.frontier]
  );

  const maxY = useMemo(() => {
    const vals = report.frontier.map((o) =>
      useHoursAxis ? o.criticalPathHoursSaved : o.riskDelta
    );
    const m = Math.max(8, ...vals);
    return Math.ceil(m / 8) * 8;
  }, [report.frontier, useHoursAxis]);

  const plotPoints = useMemo(() => {
    const innerW = PLOT_W - PAD_L - PAD_R;
    const innerH = PLOT_H - PAD_T - PAD_B;
    return report.frontier.map((opt) => {
      const yVal = useHoursAxis ? opt.criticalPathHoursSaved : opt.riskDelta;
      const x = PAD_L + (opt.frictionScore / maxFriction) * innerW;
      const y = PAD_T + innerH - (yVal / maxY) * innerH;
      return { opt, x, y, yVal };
    });
  }, [report.frontier, maxFriction, maxY, useHoursAxis]);

  const envelopePoints = useMemo(() => {
    const bestByX = new Map<number, (typeof plotPoints)[number]>();
    for (const p of plotPoints) {
      const prev = bestByX.get(p.opt.frictionScore);
      if (!prev || p.yVal > prev.yVal) {
        bestByX.set(p.opt.frictionScore, p);
      }
    }
    const sorted = Array.from(bestByX.values()).sort(
      (a, b) => a.opt.frictionScore - b.opt.frictionScore
    );
    const envelope: Array<(typeof plotPoints)[number]> = [];
    let bestY = -1;
    for (const p of sorted) {
      if (p.yVal > bestY || envelope.length === 0) {
        envelope.push(p);
        bestY = Math.max(bestY, p.yVal);
      }
    }
    const lastSorted = sorted[sorted.length - 1];
    const lastEnv = envelope[envelope.length - 1];
    if (lastSorted && lastEnv && lastSorted.x > lastEnv.x) {
      envelope.push({ ...lastSorted, y: lastEnv.y, yVal: lastEnv.yVal });
    }
    return envelope;
  }, [plotPoints]);

  const curvePath = useMemo(() => {
    if (envelopePoints.length === 0) {
      return '';
    }
    return envelopePoints
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
  }, [envelopePoints]);

  const areaPath = useMemo(() => {
    const first = envelopePoints[0];
    const last = envelopePoints[envelopePoints.length - 1];
    if (!first || !last) {
      return '';
    }
    const baseY = PLOT_H - PAD_B;
    return `${curvePath} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`;
  }, [curvePath, envelopePoints]);

  const activePoint =
    plotPoints.find((p) => p.opt.id === (hoveredId ?? previewOffer?.id)) ?? null;

  function handleHover(opt: CounterOfferOption | null) {
    setHoveredId(opt?.id ?? null);
    onPreviewCounterOffer(opt);
  }

  return (
    <section className="brief-card pareto-section">
      <div className="brief-header">
        <div>
          <p className="kicker">PARETO CONCESSION LATTICE · LIVE GHOST-DIFF OPTIMIZER</p>
          <h3 className="editorial-heading">Counter-Offer Playbooks &amp; Fast-Track Frontier</h3>
        </div>
        <div className="dag-summary-pills">
          <span className="badge badge-indigo">
            {report.statesEvaluated} states · {report.computeMs}ms · $0 LLM
          </span>
          <span className="badge badge-muted">
            {report.frontier.length} non-dominated option{report.frontier.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {report.frontier.length === 0 ? (
        <p className="muted-note">
          This contract is already at minimal commercial friction (0% discount, Net 30, standard
          clauses). No further counter-offer reductions are available.
        </p>
      ) : (
        <div className="pareto-grid">
          <div className="pareto-plot-card">
            <div className="pareto-plot-head">
              <span className="tier-label">
                2D Pareto Skyline · Hover any node to ghost-preview DAG bypasses
              </span>
              <span className={`badge ${activePoint ? 'badge-indigo' : 'badge-muted'}`}>
                {activePoint
                  ? `-${activePoint.opt.criticalPathHoursSaved}h CPM · -${activePoint.opt.riskDelta} risk`
                  : 'Hover a dot or card'}
              </span>
            </div>
            <svg
              viewBox={`0 0 ${PLOT_W} ${PLOT_H}`}
              className="pareto-svg"
              role="img"
              aria-label="Pareto Frontier Plot of Negotiation Friction versus Critical Path Hours Saved"
            >
              <defs>
                <linearGradient id="paretoAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--indigo)" stopOpacity="0.26" />
                  <stop offset="100%" stopColor="var(--indigo)" stopOpacity="0.02" />
                </linearGradient>
                <filter
                  id="paretoGlow"
                  filterUnits="userSpaceOnUse"
                  x="0"
                  y="0"
                  width={PLOT_W}
                  height={PLOT_H}
                >
                  <feGaussianBlur stdDeviation="2.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = PAD_T + (1 - t) * (PLOT_H - PAD_T - PAD_B);
                const val = Math.round(t * maxY);
                return (
                  <g key={`y-${t}`}>
                    <line
                      x1={PAD_L}
                      y1={y}
                      x2={PLOT_W - PAD_R}
                      y2={y}
                      className="pareto-grid-line"
                    />
                    <text x={PAD_L - 8} y={y + 4} textAnchor="end" className="pareto-axis-tick">
                      {useHoursAxis ? `${val}h` : `${val}`}
                    </text>
                  </g>
                );
              })}

              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const x = PAD_L + t * (PLOT_W - PAD_L - PAD_R);
                const val = Math.round(t * maxFriction);
                return (
                  <g key={`x-${t}`}>
                    <line
                      x1={x}
                      y1={PAD_T}
                      x2={x}
                      y2={PLOT_H - PAD_B}
                      className="pareto-grid-line"
                    />
                    <text
                      x={x}
                      y={PLOT_H - PAD_B + 16}
                      textAnchor="middle"
                      className="pareto-axis-tick"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              <text
                x={(PAD_L + PLOT_W - PAD_R) / 2}
                y={PLOT_H - 4}
                textAnchor="middle"
                className="pareto-axis-label"
              >
                Negotiation Friction Score (Lower = Easier Customer Sign-Off)
              </text>
              <text
                x={14}
                y={(PAD_T + PLOT_H - PAD_B) / 2}
                textAnchor="middle"
                transform={`rotate(-90 14 ${(PAD_T + PLOT_H - PAD_B) / 2})`}
                className="pareto-axis-label"
              >
                {useHoursAxis ? 'CPM Hours Saved' : 'Risk Pts Cut'}
              </text>

              {areaPath ? <path d={areaPath} fill="url(#paretoAreaGrad)" /> : null}
              {curvePath ? (
                <path
                  d={curvePath}
                  fill="none"
                  className="pareto-curve"
                  filter="url(#paretoGlow)"
                />
              ) : null}

              {plotPoints.map(({ opt, x, y }) => {
                const isPlaybook = opt.label !== 'Pareto Frontier';
                const isSelected = previewOffer?.id === opt.id;
                return (
                  <g
                    key={opt.id}
                    className="pareto-node"
                    tabIndex={0}
                    role="button"
                    aria-label={`${opt.label}: ${opt.summary}`}
                    onMouseEnter={() => handleHover(opt)}
                    onMouseLeave={() => handleHover(null)}
                    onFocus={() => handleHover(opt)}
                    onBlur={() => handleHover(null)}
                    onClick={() => {
                      if (!locked && !busy) {
                        void onApplyCounterOffer(opt);
                      }
                    }}
                  >
                    {isSelected ? (
                      <circle cx={x} cy={y} r={11} className="pareto-halo" />
                    ) : null}
                    <circle
                      cx={x}
                      cy={y}
                      r={isPlaybook ? 6.5 : 4.5}
                      className={`pareto-dot ${isPlaybook ? 'playbook' : ''} ${isSelected ? 'active' : ''}`}
                    />
                  </g>
                );
              })}
            </svg>
            <div className="pareto-legend">
              <span className="legend-item">
                <i className="legend-dot playbook" /> Named Playbook
              </span>
              <span className="legend-item">
                <i className="legend-dot frontier" /> Pareto Frontier Point
              </span>
              <span className="legend-item">Click any point or card to apply terms</span>
            </div>
          </div>

          <div className="playbook-stack">
            {report.playbooks.map((opt) => {
              const isPreviewing = previewOffer?.id === opt.id;
              return (
                <article
                  key={opt.id}
                  className={`playbook-card ${isPreviewing ? 'previewing' : ''}`}
                  onMouseEnter={() => handleHover(opt)}
                  onMouseLeave={() => handleHover(null)}
                  onFocus={() => handleHover(opt)}
                  onBlur={() => handleHover(null)}
                >
                  <div className="playbook-head">
                    <strong className="playbook-title">{opt.label}</strong>
                    <span className="badge badge-indigo">Friction {opt.frictionScore}</span>
                  </div>
                  <p className="playbook-summary">{opt.summary}</p>
                  <div className="playbook-metrics">
                    <span className="metric-chip metric-ok">
                      -{opt.criticalPathHoursSaved}h CPM
                    </span>
                    <span className="metric-chip">
                      Risk {report.baselineRiskScore} → {opt.riskScore}
                    </span>
                    <span className="metric-chip metric-gold">
                      +${opt.economicYieldUsd.toLocaleString('en-US')} yield
                    </span>
                  </div>
                  {opt.eliminatedGates.length > 0 ? (
                    <div className="playbook-bypass-row">
                      <span className="bypass-prefix">Bypasses:</span>
                      {opt.eliminatedGates.map((g) => (
                        <span key={g} className="badge state-approved">
                          {g.replace(/_/g, ' ')}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="gate-deps">
                      Reduces risk &amp; margin leakage while keeping required executive oversight.
                    </p>
                  )}
                  <button
                    type="button"
                    className="btn btn-indigo btn-sm"
                    disabled={busy || locked}
                    onClick={() => void onApplyCounterOffer(opt)}
                  >
                    {locked ? `Locked (${item.dag.verdict.replace(/_/g, ' ')})` : 'Apply Counter-Offer'}
                  </button>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
