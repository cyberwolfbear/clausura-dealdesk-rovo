import { useCallback, useEffect, useRef, useState } from 'react';
import {
  detectHostContext,
  fetchDashboard,
  fetchIssueDeal,
  submitCreateDeal,
  submitGateDecision,
  submitPublishMemo,
  submitUpdateTerms,
  triggerLoadDemo,
  triggerReset
} from './bridge';
import { ApprovalPipeline } from './components/ApprovalPipeline';
import { ClauseTuner } from './components/ClauseTuner';
import { IssueDealPanel } from './components/IssueDealPanel';
import { ParetoOptimizer } from './components/ParetoOptimizer';
import { RovoConsole } from './components/RovoConsole';
import type {
  ClauseFlag,
  ConfluencePublishResult,
  CounterOfferOption,
  DealDeskDashboard,
  DealRecord,
  DepartmentGate,
  EnrichedDeal,
  HostContext,
  PaymentTerms
} from './types';

export function App() {
  const [host, setHost] = useState<HostContext>({ isPanel: false, colorMode: 'light' });
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [dashboard, setDashboard] = useState<DealDeskDashboard | null>(null);
  const [panelState, setPanelState] = useState<{ issueKey: string; deal: EnrichedDeal | null } | null>(
    null
  );
  const [selectedDealId, setSelectedDealId] = useState<string>('');
  const [previewOffer, setPreviewOffer] = useState<CounterOfferOption | null>(null);
  const [lastMemo, setLastMemo] = useState<{
    dealId: string;
    result: ConfluencePublishResult;
  } | null>(null);
  const [initError, setInitError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [showModal, setShowModal] = useState(false);

  const [newCustomer, setNewCustomer] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newSegment, setNewSegment] = useState<DealRecord['segment']>('ENTERPRISE');
  const [newAcv, setNewAcv] = useState('160000');
  const [newDiscount, setNewDiscount] = useState('20');
  const [newTerms, setNewTerms] = useState<PaymentTerms>('NET_60');

  const reqSeqRef = useRef(0);

  const refreshDashboard = useCallback(async () => {
    const seq = reqSeqRef.current + 1;
    reqSeqRef.current = seq;
    const data = await fetchDashboard();
    if (seq !== reqSeqRef.current) {
      return;
    }
    setDashboard(data);
    setSelectedDealId((prev) => {
      if (prev && data.deals.some((d) => d.deal.id === prev)) {
        return prev;
      }
      return data.deals[0]?.deal.id ?? '';
    });
  }, []);

  const bootstrap = useCallback(async () => {
    setInitError('');
    try {
      const ctx = await detectHostContext();
      setHost(ctx);
      setTheme(ctx.colorMode);
      if (ctx.isPanel) {
        const panel = await fetchIssueDeal(ctx.issueKey ?? 'LEGAL-201');
        setPanelState(panel);
      } else {
        const data = await fetchDashboard();
        if (data.deals.length === 0 && data.mode === 'SIMULATOR') {
          const seeded = await triggerLoadDemo();
          setDashboard(seeded);
          setSelectedDealId(seeded.deals[0]?.deal.id ?? '');
        } else {
          setDashboard(data);
          setSelectedDealId(data.deals[0]?.deal.id ?? '');
        }
      }
    } catch (err) {
      setInitError(err instanceof Error ? err.message : 'Failed to initialize Clausura DealDesk.');
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!showModal) {
      return;
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setShowModal(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showModal]);

  async function handleLoadDemo() {
    setBusy(true);
    try {
      if (host.isPanel) {
        await triggerLoadDemo();
        setPanelState(await fetchIssueDeal(host.issueKey ?? 'LEGAL-201'));
      } else {
        const seeded = await triggerLoadDemo();
        reqSeqRef.current += 1;
        setDashboard(seeded);
        setSelectedDealId(seeded.deals[0]?.deal.id ?? '');
      }
      setPreviewOffer(null);
      setLastMemo(null);
      setToast('Loaded 4 enterprise deal-desk contracts across risk and SLA tiers.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to load demo deals.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    setBusy(true);
    try {
      const empty = await triggerReset();
      reqSeqRef.current += 1;
      setDashboard(empty);
      setSelectedDealId('');
      setPreviewOffer(null);
      setLastMemo(null);
      setToast('Cleared deal-desk workspace.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to reset workspace.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDecide(
    dealId: string,
    department: DepartmentGate,
    decision: 'APPROVED' | 'REJECTED',
    rationale: string
  ) {
    setBusy(true);
    try {
      const res = await submitGateDecision(dealId, department, decision, rationale);
      if (!res.ok) {
        setToast(res.error);
      } else {
        setLastMemo((prev) => (prev?.dealId === dealId ? null : prev));
        setToast(`${department} recorded ${decision} on ${dealId}.`);
        if (host.isPanel) {
          setPanelState(await fetchIssueDeal(host.issueKey ?? 'LEGAL-201'));
        } else {
          await refreshDashboard();
        }
      }
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Decision failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTerms(
    dealId: string,
    updates: {
      discountPercent?: number;
      paymentTerms?: PaymentTerms;
      clauseFlags?: ClauseFlag[];
    }
  ) {
    setBusy(true);
    try {
      await submitUpdateTerms(dealId, updates);
      setPreviewOffer(null);
      setLastMemo((prev) => (prev?.dealId === dealId ? null : prev));
      await refreshDashboard();
      setToast(`Updated terms on ${dealId}. Approval DAG recalculated (prior decisions reset).`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Term update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyCounterOffer(dealId: string, option: CounterOfferOption) {
    await handleUpdateTerms(dealId, {
      discountPercent: option.discountPercent,
      paymentTerms: option.paymentTerms,
      clauseFlags: option.clauseFlags
    });
  }

  async function handlePublishMemo(dealId: string, spaceKey: string) {
    setBusy(true);
    try {
      const result = await submitPublishMemo(dealId, spaceKey);
      setLastMemo({ dealId, result });
      if (host.isPanel) {
        setPanelState(await fetchIssueDeal(host.issueKey ?? 'LEGAL-201'));
      } else {
        await refreshDashboard();
      }
      setToast(
        result.published
          ? `Published Confluence approval memo for ${dealId}.`
          : result.degradedReason ?? `Generated copyable approval memo for ${dealId}.`
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Memo generation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDeal(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await submitCreateDeal({
        customerName: newCustomer,
        contractTitle: newTitle,
        segment: newSegment,
        acvUsd: Number(newAcv),
        termMonths: 24,
        discountPercent: Number(newDiscount),
        paymentTerms: newTerms,
        clauseFlags: ['CUSTOM_DPA']
      });
      setShowModal(false);
      setNewCustomer('');
      setNewTitle('');
      setSelectedDealId(created.deal.id);
      setPreviewOffer(null);
      await refreshDashboard();
      setToast(`Created ${created.deal.id} (${created.deal.customerName}).`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not create deal.');
    } finally {
      setBusy(false);
    }
  }

  if (initError) {
    return (
      <div className="center-state">
        <p>{initError}</p>
        <button type="button" className="btn btn-indigo" onClick={() => void bootstrap()}>
          Retry
        </button>
      </div>
    );
  }

  if (host.isPanel) {
    if (!panelState) {
      return <div className="center-state">Loading Clausura DealDesk context…</div>;
    }
    return (
      <IssueDealPanel
        issueKey={panelState.issueKey}
        item={panelState.deal}
        busy={busy}
        toast={toast}
        onDismissToast={() => setToast('')}
        onDecide={handleDecide}
        onPublishMemo={handlePublishMemo}
        onLoadDemo={handleLoadDemo}
      />
    );
  }

  if (!dashboard) {
    return <div className="center-state">Initializing Clausura DealDesk…</div>;
  }

  const activeDeal =
    dashboard.deals.find((d) => d.deal.id === selectedDealId) ?? dashboard.deals[0] ?? null;

  return (
    <div className="brief-shell">
      <header className="exec-header">
        <div className="exec-brand">
          <img src="./icon.svg" alt="Clausura DealDesk" className="exec-icon" />
          <div>
            <div className="exec-title-line">
              <h1 className="exec-title">Clausura DealDesk</h1>
              <span className="badge badge-muted">
                {dashboard.simulated ? 'SIMULATED WORKSPACE' : 'FORGE LIVE'}
              </span>
            </div>
            <p className="exec-sub">
              Rovo Contract Risk Counsel · CPM Topological DAG · Pareto Counter-Offer Optimizer · Confluence v2 Briefs
            </p>
          </div>
        </div>

        <div className="exec-actions">
          <button
            type="button"
            className="btn btn-indigo"
            disabled={busy}
            onClick={() => setShowModal(true)}
          >
            + New Deal
          </button>
          <button
            type="button"
            className="btn btn-soft"
            disabled={busy}
            onClick={handleLoadDemo}
          >
            Load Demo Deals
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={handleReset}>
            Reset
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
          >
            {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
          </button>
        </div>
      </header>

      {toast ? (
        <div className="notice-bar" role="status">
          <span>{toast}</span>
          <button
            type="button"
            className="icon-close"
            aria-label="Close notification"
            onClick={() => setToast('')}
          >
            ×
          </button>
        </div>
      ) : null}

      <section className="ribbon-grid" aria-label="Deal desk portfolio metrics">
        <article className="ribbon-tile">
          <span className="ribbon-label">Active Deal Pipeline</span>
          <strong className="ribbon-val">
            ${dashboard.metrics.totalPipelineUsd.toLocaleString('en-US')}
          </strong>
          <span className="ribbon-foot">{dashboard.metrics.totalDeals} deals tracked</span>
        </article>
        <article className="ribbon-tile">
          <span className="ribbon-label">SLA Escalations</span>
          <strong className="ribbon-val val-warn">{dashboard.metrics.breachedOrAtRiskSla}</strong>
          <span className="ribbon-foot">Breached or &lt;25% SLA remaining</span>
        </article>
        <article className="ribbon-tile">
          <span className="ribbon-label">Approved for Signature</span>
          <strong className="ribbon-val val-ok">{dashboard.metrics.approvedForSignature}</strong>
          <span className="ribbon-foot">All DAG gates cleared</span>
        </article>
        <article className="ribbon-tile">
          <span className="ribbon-label">Active Counsel</span>
          <strong className="ribbon-actor">{dashboard.actor.actorName}</strong>
          <span className="ribbon-foot">Rovo Agent + 2 Skills + 4 Actions</span>
        </article>
      </section>

      {dashboard.deals.length === 0 ? (
        <section className="brief-card empty-box">
          <h2 className="editorial-heading">Ready for Zero-Friction Deal-Desk Evaluation</h2>
          <p className="muted-note">
            Click <strong>Load Demo Deals</strong> to populate 4 enterprise contracts across
            CRITICAL, ELEVATED, MODERATE, and LOW risk tiers.
          </p>
          <button type="button" className="btn btn-indigo" disabled={busy} onClick={handleLoadDemo}>
            Load Demo Deals
          </button>
        </section>
      ) : (
        <>
          <nav className="deal-strip" aria-label="Deal portfolio selector">
            {dashboard.deals.map((item) => {
              const selected = activeDeal?.deal.id === item.deal.id;
              return (
                <button
                  key={item.deal.id}
                  type="button"
                  className={`deal-pill-card ${selected ? 'selected' : ''}`}
                  onClick={() => {
                    setSelectedDealId(item.deal.id);
                    setPreviewOffer(null);
                  }}
                >
                  <div className="deal-pill-top">
                    <span className="deal-id-tag">{item.deal.id}</span>
                    <span className={`badge risk-${item.risk.band.toLowerCase()}`}>
                      {item.risk.band} {item.risk.score}
                    </span>
                  </div>
                  <strong className="deal-pill-name">{item.deal.customerName}</strong>
                  <div className="deal-pill-foot">
                    <span>${item.deal.acvUsd.toLocaleString('en-US')}</span>
                    <span className={`sla-dot sla-${item.dag.slaStatus.toLowerCase()}`}>
                      {item.dag.slaStatus.replace('_', ' ')}
                    </span>
                  </div>
                </button>
              );
            })}
          </nav>

          {activeDeal ? (
            <main className="workspace-stack">
              <ApprovalPipeline
                key={activeDeal.deal.id}
                item={activeDeal}
                busy={busy}
                previewOffer={previewOffer}
                onDecide={handleDecide}
              />
              <ParetoOptimizer
                item={activeDeal}
                busy={busy}
                previewOffer={previewOffer}
                onPreviewCounterOffer={setPreviewOffer}
                onApplyCounterOffer={(opt) => handleApplyCounterOffer(activeDeal.deal.id, opt)}
              />
              <div className="brief-two-col">
                <ClauseTuner
                  item={activeDeal}
                  busy={busy}
                  onUpdateTerms={handleUpdateTerms}
                />
                <RovoConsole
                  item={activeDeal}
                  busy={busy}
                  lastMemo={lastMemo}
                  onPublishMemo={handlePublishMemo}
                  onSyncTerms={handleUpdateTerms}
                />
              </div>
            </main>
          ) : null}
        </>
      )}

      {showModal ? (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Create new deal"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowModal(false);
            }
          }}
        >
          <form className="dialog-card" onSubmit={handleCreateDeal}>
            <div className="brief-header">
              <h2 className="editorial-heading">New Commercial Deal Request</h2>
              <button
                type="button"
                className="icon-close"
                aria-label="Close modal"
                onClick={() => setShowModal(false)}
              >
                ×
              </button>
            </div>
            <div className="dialog-grid">
              <label>
                Customer Name
                <input
                  type="text"
                  required
                  value={newCustomer}
                  onChange={(e) => setNewCustomer(e.target.value)}
                  placeholder="Aurelia Financial Group"
                />
              </label>
              <label>
                Segment
                <select
                  value={newSegment}
                  onChange={(e) => setNewSegment(e.target.value as DealRecord['segment'])}
                >
                  <option value="STRATEGIC">Strategic</option>
                  <option value="ENTERPRISE">Enterprise</option>
                  <option value="MID_MARKET">Mid-Market</option>
                </select>
              </label>
              <label className="col-span-2">
                Contract Title
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="2-Year Enterprise MSA + Custom DPA"
                />
              </label>
              <label>
                ACV (USD)
                <input
                  type="number"
                  min={1000}
                  required
                  value={newAcv}
                  onChange={(e) => setNewAcv(e.target.value)}
                />
              </label>
              <label>
                Discount (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  required
                  value={newDiscount}
                  onChange={(e) => setNewDiscount(e.target.value)}
                />
              </label>
              <label className="col-span-2">
                Payment Terms
                <select
                  value={newTerms}
                  onChange={(e) => setNewTerms(e.target.value as PaymentTerms)}
                >
                  <option value="NET_30">NET 30</option>
                  <option value="NET_60">NET 60</option>
                  <option value="NET_90">NET 90</option>
                </select>
              </label>
            </div>
            <div className="dialog-foot">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-indigo" disabled={busy}>
                Route Through DealDesk
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
