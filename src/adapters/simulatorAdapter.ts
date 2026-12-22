import type { DealRecord, MemoArtifact } from '../domain/types';
import {
  sanitizeConfluenceSpaceKey,
  type ActorProfile,
  type ConfluencePublishResult,
  type DealDeskAdapter,
  type DealDeskState
} from './contracts';

export function createDemoDeals(referenceNowIso = new Date().toISOString()): DealRecord[] {
  const nowMs = Number.isFinite(Date.parse(referenceNowIso))
    ? Date.parse(referenceNowIso)
    : Date.now();
  const hoursAgo = (h: number) => new Date(nowMs - h * 3_600_000).toISOString();

  return [
    {
      id: 'DEAL-2026-201',
      issueKey: 'LEGAL-201',
      customerName: 'Helios Biotech AG',
      contractTitle: '3-Year Global Enterprise MSA + EU Data Residency Rider',
      segment: 'STRATEGIC',
      acvUsd: 340_000,
      termMonths: 36,
      discountPercent: 28,
      paymentTerms: 'NET_60',
      clauseFlags: ['UNCAPPED_LIABILITY', 'CUSTOM_DPA', 'DATA_RESIDENCY_EU_ONLY'],
      slaTargetHours: 48,
      submittedAt: hoursAgo(54),
      updatedAt: hoursAgo(6),
      ownerName: 'Maya Chen',
      decisions: [
        {
          department: 'SALES_OPS',
          decision: 'APPROVED',
          actorId: 'u-salesops',
          actorName: 'Aisha Lim (Sales Ops)',
          rationale: 'Quote SKU bundle, multi-year ramp schedule, and CRM opp ID verified.',
          decidedAt: hoursAgo(42)
        }
      ]
    },
    {
      id: 'DEAL-2026-202',
      issueKey: 'LEGAL-202',
      customerName: 'NordicGrid Energy Systems',
      contractTitle: 'Enterprise Order Form — 450 Seats + Custom Indemnity',
      segment: 'ENTERPRISE',
      acvUsd: 185_000,
      termMonths: 24,
      discountPercent: 18,
      paymentTerms: 'NET_60',
      clauseFlags: ['CUSTOM_INDEMNITY', 'NON_STANDARD_SLA'],
      slaTargetHours: 36,
      submittedAt: hoursAgo(30),
      updatedAt: hoursAgo(4),
      ownerName: 'Liam O’Connor',
      decisions: [
        {
          department: 'SALES_OPS',
          decision: 'APPROVED',
          actorId: 'u-salesops',
          actorName: 'Aisha Lim (Sales Ops)',
          rationale: 'Seat tier pricing and renewal uplift verified.',
          decidedAt: hoursAgo(24)
        },
        {
          department: 'FINANCE',
          decision: 'APPROVED',
          actorId: 'u-finance',
          actorName: 'Kenneth Tan (FP&A)',
          rationale: '18% discount keeps gross margin above 76% floor on 24-month commitment.',
          decidedAt: hoursAgo(12)
        }
      ]
    },
    {
      id: 'DEAL-2026-203',
      issueKey: 'LEGAL-203',
      customerName: 'Meridian Logistics Group',
      contractTitle: 'Mid-Market Expansion + Auto-Renewal Opt-Out',
      segment: 'MID_MARKET',
      acvUsd: 112_000,
      termMonths: 12,
      discountPercent: 16,
      paymentTerms: 'NET_30',
      clauseFlags: ['AUTO_RENEWAL_OPTOUT'],
      slaTargetHours: 24,
      submittedAt: hoursAgo(8),
      updatedAt: hoursAgo(8),
      ownerName: 'Hannah Brooks',
      decisions: []
    },
    {
      id: 'DEAL-2026-204',
      issueKey: 'LEGAL-204',
      customerName: 'Veridian Robotics Inc.',
      contractTitle: 'Standard Annual SaaS Subscription (120 Seats)',
      segment: 'MID_MARKET',
      acvUsd: 68_000,
      termMonths: 12,
      discountPercent: 10,
      paymentTerms: 'NET_30',
      clauseFlags: [],
      slaTargetHours: 24,
      submittedAt: hoursAgo(18),
      updatedAt: hoursAgo(3),
      ownerName: 'Maya Chen',
      decisions: [
        {
          department: 'SALES_OPS',
          decision: 'APPROVED',
          actorId: 'u-salesops',
          actorName: 'Aisha Lim (Sales Ops)',
          rationale: 'Standard paper with 10% partner discount within automated band.',
          decidedAt: hoursAgo(3)
        }
      ],
      confluenceMemoUrl: 'https://demo.atlassian.net/wiki/spaces/LEGAL/pages/DEAL-2026-204'
    }
  ];
}

export function createSimulatorDealAdapter(options?: {
  simulateConfluenceUnavailable?: boolean;
  actor?: ActorProfile;
}): DealDeskAdapter {
  let state: DealDeskState = {
    deals: [],
    simulated: true,
    lastUpdatedAt: new Date().toISOString()
  };

  const actor: ActorProfile = options?.actor ?? {
    actorId: 'u-counsel',
    actorName: 'Sonia Patel (Commercial Counsel)'
  };

  return {
    mode: 'SIMULATOR',

    async loadState(): Promise<DealDeskState> {
      return structuredClone(state);
    },

    async saveState(next: DealDeskState): Promise<void> {
      state = structuredClone(next);
    },

    async getCurrentActor(): Promise<ActorProfile> {
      return { ...actor };
    },

    async publishConfluenceMemo(
      spaceKey: string,
      memo: MemoArtifact
    ): Promise<ConfluencePublishResult> {
      if (options?.simulateConfluenceUnavailable) {
        return {
          published: false,
          simulated: true,
          degradedReason:
            'Simulated missing Confluence write scope. Full Markdown & ADF approval memo returned for manual copy.',
          memo
        };
      }
      const cleanKey = sanitizeConfluenceSpaceKey(spaceKey);
      const slug = encodeURIComponent(memo.title.slice(0, 48));
      return {
        published: true,
        simulated: true,
        pageUrl: `https://demo.atlassian.net/wiki/spaces/${cleanKey}/pages/${slug}`,
        memo
      };
    }
  };
}
