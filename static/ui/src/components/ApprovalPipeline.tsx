import { useMemo, useState } from 'react';
import type {
  ApprovalGateNode,
  CounterOfferOption,
  DepartmentGate,
  EnrichedDeal
} from '../types';

interface ApprovalPipelineProps {
  item: EnrichedDeal;
  busy: boolean;
  previewOffer: CounterOfferOption | null;
  onDecide: (
    dealId: string,
    department: DepartmentGate,
    decision: 'APPROVED' | 'REJECTED',
    rationale: string
  ) => Promise<void>;
}

interface DagNodePos {
  gate: ApprovalGateNode;
  x: number;
  y: number;
}

const SVG_W = 920;
const SVG_H = 236;
const NODE_W = 196;
const NODE_H = 62;

export function ApprovalPipeline({
  item,
  busy,
  previewOffer,
  onDecide
}: ApprovalPipelineProps) {
  const [rationales, setRationales] = useState<Record<string, string>>({});

  const { deal, dag } = item;
  const tier1 = dag.gates.filter((g) => g.department === 'SALES_OPS');
  const tier2 = dag.gates.filter(
    (g) => g.department === 'FINANCE' || g.department === 'LEGAL' || g.department === 'INFOSEC'
  );
  const tier3 = dag.gates.filter((g) => g.department === 'VP_DEAL_DESK');

  const bypassedSet = useMemo(
    () => new Set<DepartmentGate>(previewOffer?.eliminatedGates ?? []),
    [previewOffer]
  );

  const nodePositions = useMemo(() => {
    const map = new Map<DepartmentGate, DagNodePos>();
    const colX = { t1: 122, t2: 460, t3: 798 };

    function placeColumn(nodes: ApprovalGateNode[], x: number) {
      const count = nodes.length;
      if (count === 0) {
        return;
      }
      const usableH = SVG_H - 36;
      const step = usableH / count;
      nodes.forEach((gate, idx) => {
        const y = 18 + step * idx + step / 2;
        map.set(gate.department, { gate, x, y });
      });
    }

    placeColumn(tier1, colX.t1);
    placeColumn(tier2, colX.t2);
    placeColumn(tier3, colX.t3);
    return map;
  }, [tier1, tier2, tier3]);

  const edges = useMemo(() => {
    const list: Array<{
      id: string;
      from: DagNodePos;
      to: DagNodePos;
      isCritical: boolean;
      isActive: boolean;
      isApproved: boolean;
      isBypassed: boolean;
    }> = [];
    for (const gate of dag.gates) {
      const toPos = nodePositions.get(gate.department);
      if (!toPos) {
        continue;
      }
      for (const dep of gate.dependencies) {
        const fromPos = nodePositions.get(dep);
        if (!fromPos) {
          continue;
        }
        const isBypassed = bypassedSet.has(gate.department) || bypassedSet.has(dep);
        const isCritical =
          !isBypassed &&
          gate.isCriticalPath &&
          (fromPos.gate.isCriticalPath || fromPos.gate.state === 'APPROVED');
        const isActive = !isBypassed && gate.state === 'READY';
        const isApproved = !isBypassed && gate.state === 'APPROVED';
        list.push({
          id: `${dep}->${gate.department}`,
          from: fromPos,
          to: toPos,
          isCritical,
          isActive,
          isApproved,
          isBypassed
        });
      }
    }
    return list;
  }, [dag.gates, nodePositions, bypassedSet]);

  const slaTarget = Math.max(1, deal.slaTargetHours);
  const projectedTotal = dag.elapsedHours + dag.criticalPathRemainingHours;
  const gaugeMax = Math.max(slaTarget, projectedTotal, 1);
  const elapsedPct = Math.min(100, (dag.elapsedHours / gaugeMax) * 100);
  const cpmPct = Math.min(100 - elapsedPct, (dag.criticalPathRemainingHours / gaugeMax) * 100);
  const targetMarkerPct = Math.min(100, (slaTarget / gaugeMax) * 100);

  function renderGateCard(gate: ApprovalGateNode) {
    const key = `${deal.id}:${gate.department}`;
    const rationale =
      rationales[key] ?? `Verified policy compliance for ${gate.label}.`;
    const isActionable = gate.state === 'READY' && dag.verdict === 'IN_REVIEW';
    const isBypassed = bypassedSet.has(gate.department);

    return (
      <article
        key={gate.department}
        className={`gate-card gate-${gate.state.toLowerCase()} ${gate.isCriticalPath ? 'gate-critical' : ''} ${isBypassed ? 'gate-ghost-bypassed' : ''}`}
      >
        <div className="gate-top">
          <strong>{gate.label}</strong>
          <div className="gate-badges">
            {isBypassed ? (
              <span className="badge badge-bypassed">BYPASSED</span>
            ) : (
              <span className={`badge state-${gate.state.toLowerCase()}`}>{gate.state}</span>
            )}
          </div>
        </div>
        <div className="gate-cpm-row">
          <span className="cpm-chip">
            {gate.durationHours}h · ES {gate.esHours}h / EF {gate.efHours}h
          </span>
          {gate.isCriticalPath && !isBypassed ? (
            <span className="badge badge-bottleneck">0h SLACK · BOTTLENECK</span>
          ) : (
            <span className="cpm-slack">Slack {gate.slackHours}h</span>
          )}
        </div>
        <p className="gate-trigger">{gate.triggerReason}</p>
        {gate.dependencies.length > 0 ? (
          <p className="gate-deps">Depends on: {gate.dependencies.join(', ')}</p>
        ) : null}

        {gate.decision ? (
          <div className="gate-signed">
            <span className="signed-who">{gate.decision.actorName}</span>
            <p className="signed-note">{gate.decision.rationale}</p>
          </div>
        ) : isActionable ? (
          <div className="gate-controls">
            <input
              type="text"
              value={rationale}
              aria-label={`Decision rationale for ${gate.label}`}
              onChange={(e) =>
                setRationales((prev) => ({ ...prev, [key]: e.target.value }))
              }
              placeholder="Approval or rejection rationale..."
            />
            <div className="gate-btn-row">
              <button
                type="button"
                className="btn btn-approve"
                disabled={busy}
                onClick={() => void onDecide(deal.id, gate.department, 'APPROVED', rationale)}
              >
                Approve
              </button>
              <button
                type="button"
                className="btn btn-reject"
                disabled={busy}
                onClick={() => void onDecide(deal.id, gate.department, 'REJECTED', rationale)}
              >
                Reject
              </button>
            </div>
          </div>
        ) : null}
      </article>
    );
  }

  return (
    <section className="brief-card">
      <div className="brief-header">
        <div>
          <p className="kicker">
            TOPOLOGICAL APPROVAL DAG · CRITICAL PATH METHOD (CPM) SCHEDULER
          </p>
          <h3 className="editorial-heading">Multi-Department Sign-Off Pipeline</h3>
        </div>
        <div className="dag-summary-pills">
          <span className={`badge verdict-${dag.verdict.toLowerCase()}`}>
            {dag.verdict.replace(/_/g, ' ')}
          </span>
          <span className={`badge sla-${dag.slaStatus.toLowerCase()}`}>
            SLA {dag.slaStatus.replace('_', ' ')} ({dag.elapsedHours}h / {deal.slaTargetHours}h)
          </span>
          <span className="badge badge-indigo">
            CPM Remaining: {dag.criticalPathRemainingHours}h
          </span>
        </div>
      </div>

      <div className="sla-gauge-box">
        <div className="sla-gauge-head">
          <span className="tier-label">SLA Burn &amp; CPM Completion Forecast</span>
          <span className="sla-forecast-text">
            {dag.verdict === 'APPROVED_FOR_SIGNATURE'
              ? 'Signed off — 0h critical path remaining'
              : dag.projectedSlaBreachHours > 0
                ? `Projected SLA breach by +${dag.projectedSlaBreachHours}h (${projectedTotal.toFixed(1)}h vs ${slaTarget}h target)`
                : `Projected on time (${projectedTotal.toFixed(1)}h / ${slaTarget}h SLA)`}
          </span>
        </div>
        <div className="sla-gauge-track">
          <div
            className="sla-seg-elapsed"
            style={{ width: `${elapsedPct}%` }}
            title={`Elapsed: ${dag.elapsedHours}h`}
          />
          <div
            className={`sla-seg-cpm ${dag.projectedSlaBreachHours > 0 ? 'breach' : ''}`}
            style={{ width: `${cpmPct}%` }}
            title={`Critical Path Remaining: ${dag.criticalPathRemainingHours}h`}
          />
          <div
            className="sla-target-pin"
            style={{ left: `${targetMarkerPct}%` }}
            title={`SLA Target: ${slaTarget}h`}
          />
        </div>
        <div className="sla-gauge-legend">
          <span>Elapsed: {dag.elapsedHours}h</span>
          <span>Critical Path Remaining: {dag.criticalPathRemainingHours}h</span>
          <span>Target: {slaTarget}h</span>
        </div>
      </div>

      <div
        className={`ghost-diff-banner ${previewOffer ? 'ghost-diff-active' : 'ghost-diff-idle'}`}
        role="status"
      >
        {previewOffer ? (
          <>
            <strong>Ghost-Diff Preview · {previewOffer.label}:</strong>{' '}
            {previewOffer.eliminatedGates.length > 0
              ? `Eliminates ${previewOffer.eliminatedGates.map((g) => g.replace(/_/g, ' ')).join(', ')}`
              : 'Preserves gates while lowering commercial risk'}{' '}
            · Saves <strong>{previewOffer.criticalPathHoursSaved}h</strong> CPM · Risk{' '}
            <strong>
              {item.risk.score} → {previewOffer.riskScore}
            </strong>
          </>
        ) : (
          <span>
            Ghost-Diff Ready: Hover any Counter-Offer Playbook below to preview bypassed DAG gates.
          </span>
        )}
      </div>

      <div className="dag-svg-wrap">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="dag-svg"
          role="img"
          aria-label="Topological Approval DAG with Critical Path Method edges"
        >
          <defs>
            <filter
              id="cpmGlow"
              filterUnits="userSpaceOnUse"
              x="0"
              y="0"
              width={SVG_W}
              height={SVG_H}
            >
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <marker
              id="dagArrowCritical"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--crimson)" />
            </marker>
            <marker
              id="dagArrowDefault"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--indigo)" />
            </marker>
          </defs>

          <text x={122} y={14} textAnchor="middle" className="dag-col-title">
            TIER 1 · INTAKE
          </text>
          <text x={460} y={14} textAnchor="middle" className="dag-col-title">
            TIER 2 · PARALLEL SPECIALISTS
          </text>
          <text x={798} y={14} textAnchor="middle" className="dag-col-title">
            TIER 3 · EXECUTIVE JOIN
          </text>

          {edges.map((e) => {
            const x1 = e.from.x + NODE_W / 2;
            const y1 = e.from.y;
            const x2 = e.to.x - NODE_W / 2;
            const y2 = e.to.y;
            const dx = (x2 - x1) * 0.48;
            const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
            const cls = e.isBypassed
              ? 'dag-edge bypassed'
              : e.isCritical
                ? 'dag-edge critical'
                : e.isActive
                  ? 'dag-edge active'
                  : e.isApproved
                    ? 'dag-edge approved'
                    : 'dag-edge locked';
            return (
              <path
                key={e.id}
                d={d}
                fill="none"
                className={cls}
                markerEnd={
                  e.isBypassed
                    ? undefined
                    : e.isCritical
                      ? 'url(#dagArrowCritical)'
                      : 'url(#dagArrowDefault)'
                }
                filter={e.isCritical ? 'url(#cpmGlow)' : undefined}
              />
            );
          })}

          {Array.from(nodePositions.values()).map(({ gate, x, y }) => {
            const isBypassed = bypassedSet.has(gate.department);
            const rx = x - NODE_W / 2;
            const ry = y - NODE_H / 2;
            const nodeCls = isBypassed
              ? 'dag-node-rect bypassed'
              : gate.isCriticalPath
                ? 'dag-node-rect critical'
                : `dag-node-rect state-${gate.state.toLowerCase()}`;
            return (
              <g key={gate.department} className="dag-svg-node">
                <rect x={rx} y={ry} width={NODE_W} height={NODE_H} rx={10} className={nodeCls} />
                <text x={rx + 12} y={ry + 22} className="dag-node-title">
                  {gate.label}
                </text>
                <text
                  x={rx + NODE_W - 10}
                  y={ry + 22}
                  textAnchor="end"
                  className={`dag-node-status ${isBypassed ? 'bypassed' : gate.state.toLowerCase()}`}
                >
                  {isBypassed ? 'BYPASSED' : gate.state}
                </text>
                <text x={rx + 12} y={ry + 44} className="dag-node-meta">
                  {gate.durationHours}h · ES {gate.esHours}h→EF {gate.efHours}h
                </text>
                <text
                  x={rx + NODE_W - 10}
                  y={ry + 44}
                  textAnchor="end"
                  className={
                    gate.isCriticalPath && !isBypassed ? 'dag-node-cpm' : 'dag-node-meta'
                  }
                >
                  {gate.isCriticalPath && !isBypassed ? '0h SLACK' : `Slack ${gate.slackHours}h`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="dag-tiers">
        <div className="dag-tier">
          <span className="tier-label">Tier 1 · Intake</span>
          <div className="tier-stack">{tier1.map(renderGateCard)}</div>
        </div>
        <div className="dag-tier tier-wide">
          <span className="tier-label">Tier 2 · Parallel Specialist Review</span>
          <div className="tier-parallel">
            {tier2.length > 0 ? (
              tier2.map(renderGateCard)
            ) : (
              <p className="muted-note">No specialist escalations required for standard terms.</p>
            )}
          </div>
        </div>
        <div className="dag-tier">
          <span className="tier-label">Tier 3 · Executive Join</span>
          <div className="tier-stack">
            {tier3.length > 0 ? (
              tier3.map(renderGateCard)
            ) : (
              <p className="muted-note">Below executive escalation threshold.</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
