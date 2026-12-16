import { useMemo, useState } from 'react';
import { evaluateApprovalDag } from '../../../../src/domain/approvalDag';
import {
  SAMPLE_CONTRACT_RIDERS,
  scanContractRedlines
} from '../../../../src/domain/clauseScanner';
import { buildApprovalMemo } from '../../../../src/domain/memoBuilder';
import { evaluateDealRisk } from '../../../../src/domain/riskEngine';
import type {
  ClauseFlag,
  ConfluencePublishResult,
  EnrichedDeal,
  PaymentTerms
} from '../types';

interface RovoConsoleProps {
  item: EnrichedDeal;
  busy: boolean;
  lastMemo: { dealId: string; result: ConfluencePublishResult } | null;
  onPublishMemo: (dealId: string, spaceKey: string) => Promise<void>;
  onSyncTerms: (
    dealId: string,
    updates: {
      discountPercent?: number;
      paymentTerms?: PaymentTerms;
      clauseFlags?: ClauseFlag[];
    }
  ) => Promise<void>;
}

type WorkbenchTab = 'redline-scanner' | 'rovo-actions' | 'executive-memo';
type MemoViewMode = 'wysiwyg' | 'markdown' | 'adf';

interface ActionExecutionResult {
  action: 'score-deal-risk' | 'route-approvals';
  latencyMs: number;
  executedAt: string;
  payload: Record<string, unknown>;
}

export function RovoConsole({
  item,
  busy,
  lastMemo,
  onPublishMemo,
  onSyncTerms
}: RovoConsoleProps) {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('redline-scanner');
  const [riderText, setRiderText] = useState<string>(
    SAMPLE_CONTRACT_RIDERS[0]?.text ?? ''
  );
  const [copiedId, setCopiedId] = useState<string>('');
  const [actionResult, setActionResult] = useState<ActionExecutionResult | null>(null);
  const [memoView, setMemoView] = useState<MemoViewMode>('wysiwyg');
  const [spaceKey, setSpaceKey] = useState('LEGAL');

  const { deal, risk, dag } = item;
  const locked = dag.verdict !== 'IN_REVIEW';

  const scanReport = useMemo(() => scanContractRedlines(riderText), [riderText]);

  const activeMemo = useMemo(() => {
    if (lastMemo && lastMemo.dealId === deal.id) {
      return lastMemo.result.memo;
    }
    return buildApprovalMemo(deal, deal.updatedAt);
  }, [lastMemo, deal]);

  const highlightedSegments = useMemo(() => {
    const segs: Array<{
      key: string;
      text: string;
      match?: (typeof scanReport.matches)[number];
    }> = [];
    let cursor = 0;
    for (const m of scanReport.matches) {
      if (m.start > cursor) {
        segs.push({ key: `t-${cursor}`, text: scanReport.text.slice(cursor, m.start) });
      }
      segs.push({
        key: `m-${m.start}-${m.end}`,
        text: scanReport.text.slice(m.start, m.end),
        match: m
      });
      cursor = m.end;
    }
    if (cursor < scanReport.text.length) {
      segs.push({ key: `t-${cursor}`, text: scanReport.text.slice(cursor) });
    }
    return segs;
  }, [scanReport]);

  async function copyText(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? '' : prev));
      }, 1800);
    } catch {
      setCopiedId('');
    }
  }

  function runLiveRovoAction(action: 'score-deal-risk' | 'route-approvals') {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let payload: Record<string, unknown>;
    if (action === 'score-deal-risk') {
      const liveRisk = evaluateDealRisk(deal);
      payload = {
        ok: true,
        dealId: deal.id,
        issueKey: deal.issueKey,
        customerName: deal.customerName,
        risk: liveRisk
      };
    } else {
      const liveDag = evaluateApprovalDag(deal, new Date().toISOString());
      payload = {
        ok: true,
        dealId: deal.id,
        issueKey: deal.issueKey,
        verdict: liveDag.verdict,
        slaStatus: liveDag.slaStatus,
        criticalPathRemainingHours: liveDag.criticalPathRemainingHours,
        projectedSlaBreachHours: liveDag.projectedSlaBreachHours,
        readyGates: liveDag.readyGates,
        gates: liveDag.gates
      };
    }
    const elapsed = Math.max(
      0.04,
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
    );
    setActionResult({
      action,
      latencyMs: Number(elapsed.toFixed(2)),
      executedAt: new Date().toISOString(),
      payload
    });
  }

  async function handleSyncDetected() {
    await onSyncTerms(deal.id, {
      ...(scanReport.detectedDiscountPercent !== undefined
        ? { discountPercent: scanReport.detectedDiscountPercent }
        : {}),
      ...(scanReport.detectedPaymentTerms !== undefined
        ? { paymentTerms: scanReport.detectedPaymentTerms }
        : {}),
      clauseFlags: scanReport.detectedFlags
    });
  }

  return (
    <section className="brief-card">
      <div className="brief-header">
        <div>
          <p className="kicker">ROVO LIVE COUNSEL WORKBENCH · ZERO-LLM DETERMINISTIC ENGINE</p>
          <h3 className="editorial-heading">Redline Scanner, Rovo Actions &amp; Confluence Brief</h3>
        </div>
        <span className="badge badge-indigo">rovo:agent · 2 skills · 4 actions</span>
      </div>

      <div className="skill-tabs" role="tablist" aria-label="Live Counsel Workbench Tabs">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'redline-scanner'}
          className={`skill-tab ${activeTab === 'redline-scanner' ? 'active' : ''}`}
          onClick={() => setActiveTab('redline-scanner')}
        >
          1 · Redline Scanner
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'rovo-actions'}
          className={`skill-tab ${activeTab === 'rovo-actions' ? 'active' : ''}`}
          onClick={() => setActiveTab('rovo-actions')}
        >
          2 · Live Rovo Actions
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'executive-memo'}
          className={`skill-tab ${activeTab === 'executive-memo' ? 'active' : ''}`}
          onClick={() => setActiveTab('executive-memo')}
        >
          3 · Executive Memo Brief
        </button>
      </div>

      {activeTab === 'redline-scanner' ? (
        <div className="rovo-preview-box">
          <div className="sample-rider-row">
            {SAMPLE_CONTRACT_RIDERS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                className={`sample-chip ${riderText === sample.text ? 'active' : ''}`}
                onClick={() => setRiderText(sample.text)}
                title={sample.subtitle}
              >
                {sample.title}
              </button>
            ))}
          </div>

          <label className="scanner-label">
            <span>Paste MSA / DPA Rider Clause Text (Deterministic Negation-Aware Scan · {scanReport.computeMs}ms)</span>
            <textarea
              className="scanner-textarea"
              rows={4}
              value={riderText}
              onChange={(e) => setRiderText(e.target.value)}
              placeholder="Paste customer contract redlines here..."
            />
          </label>

          <div className="scanner-highlight-box" aria-label="Inline redline span highlights">
            {highlightedSegments.length > 0 ? (
              highlightedSegments.map((seg) =>
                seg.match ? (
                  <mark
                    key={seg.key}
                    className={`redline-mark ${seg.match.riskPoints >= 20 ? 'mark-high' : 'mark-med'}`}
                    title={`${seg.match.label} · ${seg.match.policyCitation}`}
                  >
                    {seg.text}
                  </mark>
                ) : (
                  <span key={seg.key}>{seg.text}</span>
                )
              )
            ) : (
              <span className="muted-note">Enter contract text above to scan clauses.</span>
            )}
          </div>

          <div className="scanner-terms-bar">
            <div className="scanner-detected-pills">
              <span className="tool-chip">
                Flags: {scanReport.detectedFlags.length}
              </span>
              {scanReport.detectedAcvUsd !== undefined ? (
                <span className="tool-chip">
                  ACV: ${scanReport.detectedAcvUsd.toLocaleString('en-US')}
                </span>
              ) : null}
              {scanReport.detectedDiscountPercent !== undefined ? (
                <span className="tool-chip">
                  Discount: {scanReport.detectedDiscountPercent}%
                </span>
              ) : null}
              {scanReport.detectedPaymentTerms !== undefined ? (
                <span className="tool-chip">
                  Terms: {scanReport.detectedPaymentTerms.replace('_', ' ')}
                </span>
              ) : null}
              {scanReport.safeMentions.length > 0 ? (
                <span className="badge state-approved">
                  Negation-Safe Cap Verified ({scanReport.safeMentions.length})
                </span>
              ) : null}
            </div>
            <button
              type="button"
              className="btn btn-indigo btn-sm"
              disabled={busy || locked}
              onClick={() => void handleSyncDetected()}
            >
              {locked ? `Locked (${dag.verdict.replace(/_/g, ' ')})` : 'Sync Detected Terms to Deal'}
            </button>
          </div>

          {scanReport.matches.length > 0 ? (
            <ul className="scanner-match-list">
              {scanReport.matches.map((m) => (
                <li key={`${m.flag}-${m.start}`} className="scanner-match-card">
                  <div className="scanner-match-top">
                    <strong>{m.label}</strong>
                    <span className="pts-badge">+{m.riskPoints} pts</span>
                  </div>
                  <p className="gate-deps">
                    {m.policyCitation} · Span [{m.start}..{m.end}]
                  </p>
                  <p className="fallback-prose">
                    <strong>Approved Fallback:</strong> {m.fallbackClause}
                  </p>
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    onClick={() => void copyText(`${m.flag}-${m.start}`, m.fallbackClause)}
                  >
                    {copiedId === `${m.flag}-${m.start}` ? 'Copied Fallback' : 'Copy Fallback Clause'}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted-note">
              Zero non-standard redline risks detected — safe for standard commercial fast-track.
            </p>
          )}
        </div>
      ) : activeTab === 'rovo-actions' ? (
        <div className="rovo-preview-box">
          <div className="rovo-action-bar">
            <button
              type="button"
              className="btn btn-indigo btn-sm"
              onClick={() => runLiveRovoAction('score-deal-risk')}
            >
              Run score-deal-risk
            </button>
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() => runLiveRovoAction('route-approvals')}
            >
              Run route-approvals
            </button>
            <span className="badge state-approved">
              {actionResult
                ? `${actionResult.latencyMs}ms · $0 LLM · Runs on Atlassian`
                : '<2ms · $0 LLM · Runs on Atlassian'}
            </span>
          </div>

          <p className="rovo-answer">
            <strong>{deal.id} ({deal.customerName})</strong> scores{' '}
            <strong>
              {risk.score}/100 ({risk.band})
            </strong>{' '}
            · Verdict <strong>{dag.verdict.replace(/_/g, ' ')}</strong> · CPM Remaining{' '}
            <strong>{dag.criticalPathRemainingHours}h</strong>.
          </p>

          {actionResult ? (
            <div className="rovo-json-wrap">
              <div className="rovo-json-head">
                <span className="tool-chip">action: {actionResult.action}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    void copyText('rovo-json', JSON.stringify(actionResult.payload, null, 2))
                  }
                >
                  {copiedId === 'rovo-json' ? 'Copied JSON' : 'Copy JSON'}
                </button>
              </div>
              <pre className="memo-pre">{JSON.stringify(actionResult.payload, null, 2)}</pre>
            </div>
          ) : (
            <p className="muted-note">
              Click <strong>Run score-deal-risk</strong> or <strong>Run route-approvals</strong> to
              execute the live deterministic Rovo action handler and inspect the structured JSON
              returned to the Rovo Agent.
            </p>
          )}
        </div>
      ) : (
        <div className="rovo-preview-box">
          <div className="memo-publish-row">
            <input
              type="text"
              value={spaceKey}
              onChange={(e) => setSpaceKey(e.target.value)}
              placeholder="Confluence space key (LEGAL)"
              aria-label="Confluence space key"
            />
            <button
              type="button"
              className="btn btn-indigo"
              disabled={busy}
              onClick={() => void onPublishMemo(deal.id, spaceKey)}
            >
              Publish to Confluence
            </button>
          </div>

          <div className="memo-view-bar">
            <div className="memo-mode-group">
              <button
                type="button"
                className={`sample-chip ${memoView === 'wysiwyg' ? 'active' : ''}`}
                onClick={() => setMemoView('wysiwyg')}
              >
                WYSIWYG Brief
              </button>
              <button
                type="button"
                className={`sample-chip ${memoView === 'markdown' ? 'active' : ''}`}
                onClick={() => setMemoView('markdown')}
              >
                Raw Markdown
              </button>
              <button
                type="button"
                className={`sample-chip ${memoView === 'adf' ? 'active' : ''}`}
                onClick={() => setMemoView('adf')}
              >
                ADF v2 JSON
              </button>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                void copyText(
                  'memo-copy',
                  memoView === 'adf'
                    ? JSON.stringify(activeMemo.adf, null, 2)
                    : activeMemo.markdown
                )
              }
            >
              {copiedId === 'memo-copy' ? 'Copied' : memoView === 'adf' ? 'Copy ADF' : 'Copy Markdown'}
            </button>
          </div>

          {deal.confluenceMemoUrl ? (
            <p className="memo-link-note">
              Published Confluence URL: <code>{deal.confluenceMemoUrl}</code>
            </p>
          ) : null}
          {lastMemo && lastMemo.dealId === deal.id && lastMemo.result.degradedReason ? (
            <p className="degraded-note">{lastMemo.result.degradedReason}</p>
          ) : null}

          {memoView === 'wysiwyg' ? (
            <div className="confluence-preview">
              <div className={`adf-panel adf-panel-${dag.verdict.toLowerCase()}`}>
                <div className="adf-panel-title">{activeMemo.title}</div>
                <div className="adf-lozenge-row">
                  <span className={`badge verdict-${dag.verdict.toLowerCase()}`}>
                    {dag.verdict.replace(/_/g, ' ')}
                  </span>
                  <span className={`badge risk-${risk.band.toLowerCase()}`}>
                    RISK {risk.score}/100 ({risk.band})
                  </span>
                  <span className={`badge sla-${dag.slaStatus.toLowerCase()}`}>
                    SLA {dag.slaStatus.replace('_', ' ')}
                  </span>
                  <span className="badge badge-indigo">
                    CPM {dag.criticalPathRemainingHours}h
                  </span>
                </div>
                <p className="adf-panel-meta">
                  {deal.issueKey} · ${deal.acvUsd.toLocaleString('en-US')} ACV ·{' '}
                  {deal.discountPercent}% discount · {deal.paymentTerms.replace('_', ' ')}
                </p>
              </div>

              <h4 className="adf-section-title">Risk Assessment Table</h4>
              <table className="adf-table">
                <thead>
                  <tr>
                    <th>Factor</th>
                    <th>Weight</th>
                    <th>Policy Citation</th>
                  </tr>
                </thead>
                <tbody>
                  {risk.factors.length > 0 ? (
                    risk.factors.map((f) => (
                      <tr key={f.code}>
                        <td>{f.label}</td>
                        <td>
                          <span className="pts-badge">+{f.points}</span>
                        </td>
                        <td>{f.policyTrigger}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td>Standard Commercial Paper</td>
                      <td>
                        <span className="badge state-approved">0</span>
                      </td>
                      <td>No elevated policy triggers</td>
                    </tr>
                  )}
                </tbody>
              </table>

              <h4 className="adf-section-title">Approval DAG &amp; CPM Audit</h4>
              <table className="adf-table">
                <thead>
                  <tr>
                    <th>Gate</th>
                    <th>Status</th>
                    <th>CPM</th>
                    <th>Signer / Trigger</th>
                  </tr>
                </thead>
                <tbody>
                  {dag.gates.map((g) => (
                    <tr key={g.department}>
                      <td>{g.label}</td>
                      <td>
                        <span className={`badge state-${g.state.toLowerCase()}`}>{g.state}</span>
                      </td>
                      <td>
                        {g.isCriticalPath ? '0h slack' : `${g.slackHours}h slack`}
                      </td>
                      <td>{g.decision ? g.decision.actorName : 'Pending'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="adf-digest-foot">
                <span>Canonical Digest Fingerprint:</span>
                <code>{activeMemo.digestHash}</code>
              </div>
            </div>
          ) : memoView === 'markdown' ? (
            <pre className="memo-pre">{activeMemo.markdown}</pre>
          ) : (
            <pre className="memo-pre">{JSON.stringify(activeMemo.adf, null, 2)}</pre>
          )}
        </div>
      )}
    </section>
  );
}
