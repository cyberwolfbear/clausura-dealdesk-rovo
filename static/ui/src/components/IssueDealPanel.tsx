import type { DepartmentGate, EnrichedDeal } from '../types';

interface IssueDealPanelProps {
  issueKey: string;
  item: EnrichedDeal | null;
  busy: boolean;
  toast: string;
  onDismissToast: () => void;
  onDecide: (
    dealId: string,
    department: DepartmentGate,
    decision: 'APPROVED' | 'REJECTED',
    rationale: string
  ) => Promise<void>;
  onPublishMemo: (dealId: string, spaceKey: string) => Promise<void>;
  onLoadDemo: () => Promise<void>;
}

export function IssueDealPanel({
  issueKey,
  item,
  busy,
  toast,
  onDismissToast,
  onDecide,
  onPublishMemo,
  onLoadDemo
}: IssueDealPanelProps) {
  return (
    <div className="panel-wrap">
      <header className="panel-top">
        <div>
          <p className="kicker">CLAUSURA DEALDESK · ISSUE PANEL</p>
          <h2 className="editorial-heading">{issueKey} Commercial Brief</h2>
        </div>
        {item ? (
          <span className={`badge risk-${item.risk.band.toLowerCase()}`}>
            {item.risk.score}/100
          </span>
        ) : null}
      </header>

      {toast ? (
        <div className="notice-bar" role="status">
          <span>{toast}</span>
          <button
            type="button"
            className="icon-close"
            aria-label="Close notification"
            onClick={onDismissToast}
          >
            ×
          </button>
        </div>
      ) : null}

      {item ? (
        <section className="brief-card">
          <div className="panel-meta-row">
            <span className="deal-id-tag">{item.deal.id}</span>
            <span className={`badge verdict-${item.dag.verdict.toLowerCase()}`}>
              {item.dag.verdict.replace(/_/g, ' ')}
            </span>
          </div>
          <h3 className="panel-customer">{item.deal.customerName}</h3>
          <p className="muted-note">
            ${item.deal.acvUsd.toLocaleString('en-US')} ACV · {item.deal.discountPercent}% discount ·{' '}
            {item.deal.paymentTerms}
          </p>
          <p className="panel-sla">
            SLA: <strong>{item.dag.slaStatus.replace('_', ' ')}</strong> ({item.dag.completedCount}/
            {item.dag.requiredCount} gates approved)
          </p>

          <div className="panel-gates">
            {item.dag.gates.map((g) => (
              <div key={g.department} className="panel-gate-row">
                <div>
                  <strong>{g.label}</strong>
                  <span className={`badge state-${g.state.toLowerCase()}`}>{g.state}</span>
                </div>
                {g.state === 'READY' && item.dag.verdict === 'IN_REVIEW' ? (
                  <button
                    type="button"
                    className="btn btn-approve btn-sm"
                    disabled={busy}
                    onClick={() =>
                      void onDecide(
                        item.deal.id,
                        g.department,
                        'APPROVED',
                        `Approved ${g.label} from Jira issue panel.`
                      )
                    }
                  >
                    Approve
                  </button>
                ) : null}
              </div>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-indigo full-btn"
            disabled={busy}
            onClick={() => void onPublishMemo(item.deal.id, 'LEGAL')}
          >
            Publish Confluence Memo
          </button>
        </section>
      ) : (
        <section className="brief-card empty-box">
          <p>No deal-desk contract linked to {issueKey}.</p>
          <button type="button" className="btn btn-indigo" disabled={busy} onClick={onLoadDemo}>
            Load Demo Deals
          </button>
        </section>
      )}
    </div>
  );
}
