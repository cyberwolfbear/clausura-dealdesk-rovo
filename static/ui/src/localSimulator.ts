import { createSimulatorDealAdapter } from '../../../src/adapters/simulatorAdapter';
import { DealDeskService } from '../../../src/service/dealDeskService';
import type {
  ClauseFlag,
  ConfluencePublishResult,
  CreateDealPayload,
  DealDeskDashboard,
  DepartmentGate,
  EnrichedDeal,
  PaymentTerms
} from './types';

const service = new DealDeskService(createSimulatorDealAdapter());

export async function simGetDashboard(): Promise<DealDeskDashboard> {
  return service.getDashboard();
}

export async function simGetIssueDeal(issueKey: string): Promise<{
  issueKey: string;
  deal: EnrichedDeal | null;
}> {
  const dash = await service.getDashboard();
  if (dash.deals.length === 0) {
    await service.loadDemoData();
  }
  const safeKey = issueKey.trim() || 'LEGAL-201';
  const deal = await service.getDealByIdOrKey(safeKey);
  return { issueKey: safeKey, deal };
}

export async function simLoadDemoData(): Promise<DealDeskDashboard> {
  return service.loadDemoData();
}

export async function simResetData(): Promise<DealDeskDashboard> {
  return service.resetData();
}

export async function simCreateDeal(payload: CreateDealPayload): Promise<EnrichedDeal> {
  return service.createDeal(payload);
}

export async function simUpdateDealTerms(
  dealId: string,
  updates: {
    discountPercent?: number;
    paymentTerms?: PaymentTerms;
    clauseFlags?: ClauseFlag[];
  }
): Promise<EnrichedDeal> {
  return service.updateDealTerms(dealId, updates);
}

export async function simRecordDecision(
  dealId: string,
  department: DepartmentGate,
  decision: 'APPROVED' | 'REJECTED',
  rationale: string
): Promise<{ ok: true; deal: EnrichedDeal } | { ok: false; error: string }> {
  return service.recordDecision({ dealId, department, decision, rationale });
}

export async function simPublishMemo(
  dealId: string,
  spaceKey = 'LEGAL'
): Promise<ConfluencePublishResult> {
  return service.publishMemo(dealId, spaceKey);
}
