import {
  applyGateDecision,
  DEPARTMENT_ORDER,
  evaluateApprovalDag
} from '../domain/approvalDag';
import { buildApprovalMemo } from '../domain/memoBuilder';
import {
  evaluateDealRisk,
  getValidClauseFlags,
  sanitizeAcvUsd,
  sanitizeDiscountPercent,
  VALID_PAYMENT_TERMS
} from '../domain/riskEngine';
import type {
  ApprovalDagReport,
  ClauseFlag,
  DealRecord,
  DepartmentGate,
  PaymentTerms,
  RiskAssessment
} from '../domain/types';
import {
  sanitizeConfluenceSpaceKey,
  type ConfluencePublishResult,
  type DealDeskAdapter,
  type DealDeskState
} from '../adapters/contracts';
import { createDemoDeals } from '../adapters/simulatorAdapter';

export interface EnrichedDeal {
  deal: DealRecord;
  risk: RiskAssessment;
  dag: ApprovalDagReport;
}

export interface DealDeskDashboard {
  mode: 'FORGE_LIVE' | 'SIMULATOR';
  simulated: boolean;
  actor: { actorId: string; actorName: string };
  deals: EnrichedDeal[];
  metrics: {
    totalDeals: number;
    totalPipelineUsd: number;
    breachedOrAtRiskSla: number;
    approvedForSignature: number;
  };
}

export interface CreateDealInput {
  issueKey?: string;
  customerName: string;
  contractTitle: string;
  segment: DealRecord['segment'];
  acvUsd: number;
  termMonths: number;
  discountPercent: number;
  paymentTerms: PaymentTerms;
  clauseFlags: ClauseFlag[];
  slaTargetHours?: number;
}

export interface RecordDecisionInput {
  dealId: string;
  department: DepartmentGate;
  decision: 'APPROVED' | 'REJECTED';
  rationale: string;
}

const MAX_DEALS = 100;
const VALID_SEGMENTS: ReadonlySet<string> = new Set<DealRecord['segment']>([
  'ENTERPRISE',
  'MID_MARKET',
  'STRATEGIC'
]);
const VALID_DEPARTMENTS: ReadonlySet<string> = new Set<DepartmentGate>(DEPARTMENT_ORDER);
const VALID_DECISIONS: ReadonlySet<string> = new Set(['APPROVED', 'REJECTED']);

function sanitizeText(input: unknown, maxLen = 400): string {
  if (typeof input !== 'string') {
    return '';
  }
  return input.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

function assertEnum<T extends string>(
  value: unknown,
  allowed: ReadonlySet<string>,
  fieldName: string
): T {
  if (typeof value !== 'string' || !allowed.has(value)) {
    throw new Error(`Invalid ${fieldName}.`);
  }
  return value as T;
}

function nextUniqueSuffix(values: readonly string[], prefix: string, minStart = 201): number {
  let maxNum = minStart - 1;
  const re = new RegExp(`^${prefix}(\\d+)$`);
  for (const val of values) {
    const m = re.exec(val);
    if (m) {
      const parsed = Number(m[1]);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return maxNum + 1;
}

function enrichDeal(deal: DealRecord, nowIso: string): EnrichedDeal {
  return {
    deal,
    risk: evaluateDealRisk(deal),
    dag: evaluateApprovalDag(deal, nowIso)
  };
}

export class DealDeskService {
  private readonly adapter: DealDeskAdapter;

  constructor(adapter: DealDeskAdapter) {
    this.adapter = adapter;
  }

  private findDealIndex(deals: readonly DealRecord[], idOrKey: string): number {
    const query = sanitizeText(idOrKey, 48).toUpperCase();
    return deals.findIndex(
      (d) => d.id.toUpperCase() === query || d.issueKey.toUpperCase() === query
    );
  }

  private async ensureInitializedState(): Promise<DealDeskState> {
    const state = await this.adapter.loadState();
    if (
      this.adapter.mode === 'FORGE_LIVE' &&
      !state.initialized &&
      state.deals.length === 0
    ) {
      const nowIso = new Date().toISOString();
      const seeded: DealDeskState = {
        deals: createDemoDeals(nowIso),
        simulated: true,
        initialized: true,
        lastUpdatedAt: nowIso
      };
      if (this.adapter.seedInitialState) {
        return this.adapter.seedInitialState(seeded);
      }
      await this.adapter.saveState(seeded);
      return seeded;
    }
    return state;
  }

  async getDashboard(): Promise<DealDeskDashboard> {
    const [state, actor] = await Promise.all([
      this.ensureInitializedState(),
      this.adapter.getCurrentActor()
    ]);
    const nowIso = new Date().toISOString();
    const enriched = state.deals.map((d) => enrichDeal(d, nowIso));
    const totalPipelineUsd = enriched.reduce((acc, e) => acc + e.deal.acvUsd, 0);
    const breachedOrAtRiskSla = enriched.filter(
      (e) => e.dag.slaStatus === 'BREACHED' || e.dag.slaStatus === 'AT_RISK'
    ).length;
    const approvedForSignature = enriched.filter(
      (e) => e.dag.verdict === 'APPROVED_FOR_SIGNATURE'
    ).length;

    return {
      mode: this.adapter.mode,
      simulated: state.simulated,
      actor,
      deals: enriched,
      metrics: {
        totalDeals: enriched.length,
        totalPipelineUsd,
        breachedOrAtRiskSla,
        approvedForSignature
      }
    };
  }

  async getDealByIdOrKey(dealIdOrKey: string): Promise<EnrichedDeal | null> {
    const state = await this.ensureInitializedState();
    const idx = this.findDealIndex(state.deals, dealIdOrKey);
    const deal = idx >= 0 ? state.deals[idx] : undefined;
    return deal ? enrichDeal(deal, new Date().toISOString()) : null;
  }

  async loadDemoData(): Promise<DealDeskDashboard> {
    const nowIso = new Date().toISOString();
    const deals = createDemoDeals(nowIso);
    await this.adapter.saveState({
      deals,
      simulated: true,
      initialized: true,
      lastUpdatedAt: nowIso
    });
    return this.getDashboard();
  }

  async resetData(): Promise<DealDeskDashboard> {
    await this.adapter.saveState({
      deals: [],
      simulated: this.adapter.mode === 'SIMULATOR',
      initialized: true,
      lastUpdatedAt: new Date().toISOString()
    });
    return this.getDashboard();
  }

  async createDeal(input: CreateDealInput): Promise<EnrichedDeal> {
    const [state, actor] = await Promise.all([
      this.adapter.loadState(),
      this.adapter.getCurrentActor()
    ]);
    if (state.deals.length >= MAX_DEALS) {
      throw new Error(`Maximum workspace capacity (${MAX_DEALS} deals) reached.`);
    }

    const customerName = sanitizeText(input.customerName, 120);
    const contractTitle = sanitizeText(input.contractTitle, 160);
    if (customerName.length < 2 || contractTitle.length < 3) {
      throw new Error('Customer name (>=2 chars) and contract title (>=3 chars) are required.');
    }

    const segment = assertEnum<DealRecord['segment']>(input.segment, VALID_SEGMENTS, 'segment');
    const paymentTerms = assertEnum<PaymentTerms>(
      input.paymentTerms,
      VALID_PAYMENT_TERMS,
      'paymentTerms'
    );
    const acvUsd = sanitizeAcvUsd(Number(input.acvUsd));
    const discountPercent = sanitizeDiscountPercent(Number(input.discountPercent));
    const rawTerm = Number(input.termMonths);
    const termMonths = Number.isFinite(rawTerm) ? Math.max(1, Math.min(120, Math.round(rawTerm))) : 12;
    const rawSla = Number(input.slaTargetHours ?? 48);
    const slaTargetHours =
      Number.isFinite(rawSla) && rawSla > 0 ? Math.min(720, Math.round(rawSla)) : 48;
    const clauseFlags = Array.isArray(input.clauseFlags)
      ? getValidClauseFlags(input.clauseFlags)
      : [];

    const existingIds = new Set(state.deals.map((d) => d.id.toUpperCase()));
    const existingKeys = new Set(state.deals.map((d) => d.issueKey.toUpperCase()));

    let idNum = nextUniqueSuffix(
      state.deals.map((d) => d.id),
      'DEAL-2026-',
      201
    );
    let id = `DEAL-2026-${idNum}`;
    while (existingIds.has(id.toUpperCase())) {
      idNum += 1;
      id = `DEAL-2026-${idNum}`;
    }

    const requestedKey = sanitizeText(input.issueKey, 32);
    let issueKey = requestedKey;
    if (requestedKey) {
      if (existingKeys.has(requestedKey.toUpperCase())) {
        throw new Error(`A deal for Jira issue ${requestedKey} already exists.`);
      }
    } else {
      let keyNum = nextUniqueSuffix(
        state.deals.map((d) => d.issueKey),
        'LEGAL-',
        201
      );
      issueKey = `LEGAL-${keyNum}`;
      while (existingKeys.has(issueKey.toUpperCase())) {
        keyNum += 1;
        issueKey = `LEGAL-${keyNum}`;
      }
    }

    const nowIso = new Date().toISOString();
    const deal: DealRecord = {
      id,
      issueKey,
      customerName,
      contractTitle,
      segment,
      acvUsd,
      termMonths,
      discountPercent,
      paymentTerms,
      clauseFlags,
      slaTargetHours,
      submittedAt: nowIso,
      updatedAt: nowIso,
      ownerName: actor.actorName,
      decisions: []
    };

    await this.adapter.saveState({
      ...state,
      deals: [deal, ...state.deals],
      initialized: true,
      lastUpdatedAt: nowIso
    });

    return enrichDeal(deal, nowIso);
  }

  async updateDealTerms(
    dealId: string,
    updates: {
      discountPercent?: number;
      paymentTerms?: PaymentTerms;
      clauseFlags?: ClauseFlag[];
    }
  ): Promise<EnrichedDeal> {
    const safeId = sanitizeText(dealId, 48);
    const state = await this.ensureInitializedState();
    const idx = this.findDealIndex(state.deals, safeId);
    const existing = idx >= 0 ? state.deals[idx] : undefined;
    if (!existing) {
      throw new Error(`Deal ${safeId} not found.`);
    }
    const nowIso = new Date().toISOString();
    const currentDag = evaluateApprovalDag(existing, nowIso);
    if (currentDag.verdict !== 'IN_REVIEW') {
      throw new Error(`Cannot modify commercial terms once verdict is ${currentDag.verdict}.`);
    }

    const nextDiscount =
      updates.discountPercent !== undefined
        ? sanitizeDiscountPercent(Number(updates.discountPercent))
        : existing.discountPercent;
    const nextPaymentTerms =
      updates.paymentTerms !== undefined
        ? assertEnum<PaymentTerms>(updates.paymentTerms, VALID_PAYMENT_TERMS, 'paymentTerms')
        : existing.paymentTerms;
    const nextFlags =
      updates.clauseFlags !== undefined
        ? getValidClauseFlags(Array.isArray(updates.clauseFlags) ? updates.clauseFlags : [])
        : existing.clauseFlags;

    const existingSorted = [...existing.clauseFlags].sort().join(',');
    const nextSorted = [...nextFlags].sort().join(',');
    const termsChanged =
      nextDiscount !== existing.discountPercent ||
      nextPaymentTerms !== existing.paymentTerms ||
      nextSorted !== existingSorted;

    const updated: DealRecord = {
      id: existing.id,
      issueKey: existing.issueKey,
      customerName: existing.customerName,
      contractTitle: existing.contractTitle,
      segment: existing.segment,
      acvUsd: existing.acvUsd,
      termMonths: existing.termMonths,
      discountPercent: nextDiscount,
      paymentTerms: nextPaymentTerms,
      clauseFlags: nextFlags,
      slaTargetHours: existing.slaTargetHours,
      submittedAt: existing.submittedAt,
      updatedAt: nowIso,
      ownerName: existing.ownerName,
      decisions: termsChanged ? [] : existing.decisions,
      ...(!termsChanged && existing.confluenceMemoUrl
        ? { confluenceMemoUrl: existing.confluenceMemoUrl }
        : {})
    };

    const nextDeals = [...state.deals];
    nextDeals[idx] = updated;
    await this.adapter.saveState({
      ...state,
      deals: nextDeals,
      lastUpdatedAt: nowIso
    });
    return enrichDeal(updated, nowIso);
  }

  async recordDecision(
    input: RecordDecisionInput
  ): Promise<{ ok: true; deal: EnrichedDeal } | { ok: false; error: string }> {
    const department = assertEnum<DepartmentGate>(
      input.department,
      VALID_DEPARTMENTS,
      'department'
    );
    const decision = assertEnum<'APPROVED' | 'REJECTED'>(
      input.decision,
      VALID_DECISIONS,
      'decision'
    );
    const rationale = sanitizeText(input.rationale, 320);

    const [state, actor] = await Promise.all([
      this.ensureInitializedState(),
      this.adapter.getCurrentActor()
    ]);
    const idx = this.findDealIndex(state.deals, input.dealId);
    const existing = idx >= 0 ? state.deals[idx] : undefined;
    if (!existing) {
      return { ok: false, error: `Deal ${sanitizeText(input.dealId, 48)} not found.` };
    }

    const nowIso = new Date().toISOString();
    const res = applyGateDecision(existing, {
      department,
      decision,
      actorId: actor.actorId,
      actorName: actor.actorName,
      rationale,
      decidedAt: nowIso
    });
    if (!res.ok) {
      return res;
    }

    const nextDeals = [...state.deals];
    nextDeals[idx] = res.deal;
    await this.adapter.saveState({
      ...state,
      deals: nextDeals,
      lastUpdatedAt: nowIso
    });
    return { ok: true, deal: enrichDeal(res.deal, nowIso) };
  }

  async publishMemo(dealIdOrKey: string, spaceKey = 'LEGAL'): Promise<ConfluencePublishResult> {
    const state = await this.ensureInitializedState();
    const idx = this.findDealIndex(state.deals, dealIdOrKey);
    const existing = idx >= 0 ? state.deals[idx] : undefined;
    if (!existing) {
      throw new Error(`Deal ${sanitizeText(dealIdOrKey, 48)} not found.`);
    }
    const nowIso = new Date().toISOString();
    const memo = buildApprovalMemo(existing, nowIso);
    const cleanRequested = sanitizeConfluenceSpaceKey(spaceKey);
    const allowSpaceFallback = state.simulated && cleanRequested.toUpperCase() === 'LEGAL';
    const result = await this.adapter.publishConfluenceMemo(
      cleanRequested,
      memo,
      allowSpaceFallback
    );

    if (result.published && result.pageUrl) {
      const nextDeals = [...state.deals];
      nextDeals[idx] = {
        ...existing,
        confluenceMemoUrl: result.pageUrl,
        updatedAt: nowIso
      };
      await this.adapter.saveState({
        ...state,
        deals: nextDeals,
        lastUpdatedAt: nowIso
      });
    }

    return result;
  }
}
