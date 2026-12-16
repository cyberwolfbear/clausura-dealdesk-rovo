import { createForgeDealAdapter } from './adapters/forgeAdapter';
import { DealDeskService } from './service/dealDeskService';
import type { DepartmentGate } from './domain/types';

function asRecord(input: unknown): Record<string, unknown> {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return {};
}

function sanitizeDealRef(input: unknown): string {
  if (typeof input !== 'string') {
    return '';
  }
  return input.replace(/[<>]/g, '').trim().slice(0, 48);
}

export function createRovoActionHandlers(service: DealDeskService) {
  return {
    async scoreDealRiskHandler(payload: unknown) {
      const data = asRecord(payload);
      const dealId = sanitizeDealRef(data.dealId);
      const enriched = await service.getDealByIdOrKey(dealId);
      if (!enriched) {
        return { ok: false, error: `Deal ${dealId || '(missing)'} not found.` };
      }
      return {
        ok: true,
        dealId: enriched.deal.id,
        issueKey: enriched.deal.issueKey,
        customerName: enriched.deal.customerName,
        risk: enriched.risk
      };
    },

    async routeApprovalsHandler(payload: unknown) {
      const data = asRecord(payload);
      const dealId = sanitizeDealRef(data.dealId);
      const enriched = await service.getDealByIdOrKey(dealId);
      if (!enriched) {
        return { ok: false, error: `Deal ${dealId || '(missing)'} not found.` };
      }
      return {
        ok: true,
        dealId: enriched.deal.id,
        issueKey: enriched.deal.issueKey,
        verdict: enriched.dag.verdict,
        slaStatus: enriched.dag.slaStatus,
        readyGates: enriched.dag.readyGates,
        gates: enriched.dag.gates
      };
    },

    async recordGateDecisionHandler(payload: unknown) {
      const data = asRecord(payload);
      const dealId = typeof data.dealId === 'string' ? data.dealId : '';
      const department = (typeof data.department === 'string' ? data.department : '') as DepartmentGate;
      const decision = (typeof data.decision === 'string' ? data.decision : '') as
        | 'APPROVED'
        | 'REJECTED';
      const rationale = typeof data.rationale === 'string' ? data.rationale : '';
      try {
        return await service.recordDecision({ dealId, department, decision, rationale });
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Invalid gate decision input.'
        };
      }
    },

    async publishApprovalMemoHandler(payload: unknown) {
      const data = asRecord(payload);
      const dealId = typeof data.dealId === 'string' ? data.dealId : '';
      const spaceKey = typeof data.spaceKey === 'string' ? data.spaceKey : 'LEGAL';
      try {
        const result = await service.publishMemo(dealId, spaceKey);
        return { ok: true, ...result };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to publish approval memo.'
        };
      }
    }
  };
}

const liveHandlers = createRovoActionHandlers(new DealDeskService(createForgeDealAdapter()));

export const scoreDealRiskHandler = liveHandlers.scoreDealRiskHandler;
export const routeApprovalsHandler = liveHandlers.routeApprovalsHandler;
export const recordGateDecisionHandler = liveHandlers.recordGateDecisionHandler;
export const publishApprovalMemoHandler = liveHandlers.publishApprovalMemoHandler;
