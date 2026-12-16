import Resolver from '@forge/resolver';
import { createForgeDealAdapter } from './adapters/forgeAdapter';
import {
  DealDeskService,
  type CreateDealInput,
  type RecordDecisionInput
} from './service/dealDeskService';
import type { ClauseFlag, PaymentTerms } from './domain/types';

function asPayloadObject(payload: unknown): Record<string, unknown> {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    return payload as Record<string, unknown>;
  }
  return {};
}

const resolver = new Resolver();
const service = new DealDeskService(createForgeDealAdapter());

resolver.define('getDashboard', async () => service.getDashboard());

resolver.define('getIssueDeal', async ({ payload, context }) => {
  const data = asPayloadObject(payload);
  const fromPayload = typeof data.issueKey === 'string' ? data.issueKey : undefined;
  const ext = context?.extension as { issue?: { key?: string } } | undefined;
  const issueKey = fromPayload ?? ext?.issue?.key ?? 'LEGAL-201';
  let deal = await service.getDealByIdOrKey(issueKey);
  if (!deal) {
    const dash = await service.getDashboard();
    if (dash.simulated && dash.deals[0]) {
      deal = dash.deals[0];
    }
  }
  return { issueKey, deal };
});

resolver.define('loadDemoData', async () => service.loadDemoData());

resolver.define('resetData', async () => service.resetData());

resolver.define('createDeal', async ({ payload }) => {
  const data = asPayloadObject(payload);
  return service.createDeal(data as unknown as CreateDealInput);
});

resolver.define('updateDealTerms', async ({ payload }) => {
  const data = asPayloadObject(payload);
  const dealId = typeof data.dealId === 'string' ? data.dealId : '';
  return service.updateDealTerms(dealId, {
    ...(typeof data.discountPercent === 'number' ? { discountPercent: data.discountPercent } : {}),
    ...(typeof data.paymentTerms === 'string' ? { paymentTerms: data.paymentTerms as PaymentTerms } : {}),
    ...(Array.isArray(data.clauseFlags) ? { clauseFlags: data.clauseFlags as ClauseFlag[] } : {})
  });
});

resolver.define('recordDecision', async ({ payload }) => {
  const data = asPayloadObject(payload);
  return service.recordDecision(data as unknown as RecordDecisionInput);
});

resolver.define('publishMemo', async ({ payload }) => {
  const data = asPayloadObject(payload);
  const dealId = typeof data.dealId === 'string' ? data.dealId : '';
  const spaceKey = typeof data.spaceKey === 'string' ? data.spaceKey : 'LEGAL';
  return service.publishMemo(dealId, spaceKey);
});

export const handler = resolver.getDefinitions();
