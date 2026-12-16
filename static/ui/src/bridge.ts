import {
  simCreateDeal,
  simGetDashboard,
  simGetIssueDeal,
  simLoadDemoData,
  simPublishMemo,
  simRecordDecision,
  simResetData,
  simUpdateDealTerms
} from './localSimulator';
import type {
  ClauseFlag,
  ConfluencePublishResult,
  CreateDealPayload,
  DealDeskDashboard,
  DepartmentGate,
  EnrichedDeal,
  HostContext,
  PaymentTerms
} from './types';

interface ForgeBridgeApi {
  invoke: <T>(fnName: string, payload?: Record<string, unknown>) => Promise<T>;
  view: {
    getContext: () => Promise<unknown>;
  };
}

let bridgePromise: Promise<ForgeBridgeApi | null> | null = null;
let bridgeAvailable: boolean | null = null;

function isIframeRuntime(): boolean {
  return typeof window !== 'undefined' && window.parent !== window;
}

async function getForgeBridge(): Promise<ForgeBridgeApi | null> {
  if (bridgeAvailable === false || !isIframeRuntime()) {
    bridgeAvailable = false;
    return null;
  }
  if (!bridgePromise) {
    bridgePromise = import('@forge/bridge')
      .then(async (mod) => {
        const api = mod as unknown as ForgeBridgeApi;
        await api.view.getContext();
        bridgeAvailable = true;
        return api;
      })
      .catch(() => {
        bridgeAvailable = false;
        return null;
      });
  }
  return bridgePromise;
}

export async function detectHostContext(): Promise<HostContext> {
  const params = new URLSearchParams(window.location.search);
  const queryTheme = params.get('theme');
  const queryView = params.get('view');
  const queryIssue = params.get('issue') ?? undefined;

  const bridge = await getForgeBridge();
  if (bridge) {
    const ctx = (await bridge.view.getContext()) as {
      extension?: { type?: string; issue?: { key?: string } };
      theme?: { colorMode?: string };
    };
    return {
      isPanel: ctx.extension?.type === 'jira:issuePanel',
      issueKey: ctx.extension?.issue?.key,
      colorMode: ctx.theme?.colorMode === 'dark' ? 'dark' : 'light'
    };
  }

  return {
    isPanel: queryView === 'panel',
    issueKey: queryIssue,
    colorMode: queryTheme === 'dark' ? 'dark' : 'light'
  };
}

export async function fetchDashboard(): Promise<DealDeskDashboard> {
  const bridge = await getForgeBridge();
  if (bridge) {
    return (await bridge.invoke<DealDeskDashboard>('getDashboard')) as DealDeskDashboard;
  }
  return simGetDashboard();
}

export async function fetchIssueDeal(issueKey: string): Promise<{
  issueKey: string;
  deal: EnrichedDeal | null;
}> {
  const bridge = await getForgeBridge();
  if (bridge) {
    return (await bridge.invoke<{ issueKey: string; deal: EnrichedDeal | null }>('getIssueDeal', {
      issueKey
    })) as { issueKey: string; deal: EnrichedDeal | null };
  }
  return simGetIssueDeal(issueKey);
}

export async function triggerLoadDemo(): Promise<DealDeskDashboard> {
  const bridge = await getForgeBridge();
  if (bridge) {
    return (await bridge.invoke<DealDeskDashboard>('loadDemoData')) as DealDeskDashboard;
  }
  return simLoadDemoData();
}

export async function triggerReset(): Promise<DealDeskDashboard> {
  const bridge = await getForgeBridge();
  if (bridge) {
    return (await bridge.invoke<DealDeskDashboard>('resetData')) as DealDeskDashboard;
  }
  return simResetData();
}

export async function submitCreateDeal(payload: CreateDealPayload): Promise<EnrichedDeal> {
  const bridge = await getForgeBridge();
  if (bridge) {
    return (await bridge.invoke<EnrichedDeal>(
      'createDeal',
      payload as unknown as Record<string, unknown>
    )) as EnrichedDeal;
  }
  return simCreateDeal(payload);
}

export async function submitUpdateTerms(
  dealId: string,
  updates: {
    discountPercent?: number;
    paymentTerms?: PaymentTerms;
    clauseFlags?: ClauseFlag[];
  }
): Promise<EnrichedDeal> {
  const bridge = await getForgeBridge();
  if (bridge) {
    return (await bridge.invoke<EnrichedDeal>('updateDealTerms', {
      dealId,
      ...updates
    })) as EnrichedDeal;
  }
  return simUpdateDealTerms(dealId, updates);
}

export async function submitGateDecision(
  dealId: string,
  department: DepartmentGate,
  decision: 'APPROVED' | 'REJECTED',
  rationale: string
): Promise<{ ok: true; deal: EnrichedDeal } | { ok: false; error: string }> {
  const bridge = await getForgeBridge();
  if (bridge) {
    return (await bridge.invoke<
      { ok: true; deal: EnrichedDeal } | { ok: false; error: string }
    >('recordDecision', { dealId, department, decision, rationale })) as
      | { ok: true; deal: EnrichedDeal }
      | { ok: false; error: string };
  }
  return simRecordDecision(dealId, department, decision, rationale);
}

export async function submitPublishMemo(
  dealId: string,
  spaceKey = 'LEGAL'
): Promise<ConfluencePublishResult> {
  const bridge = await getForgeBridge();
  if (bridge) {
    return (await bridge.invoke<ConfluencePublishResult>('publishMemo', {
      dealId,
      spaceKey
    })) as ConfluencePublishResult;
  }
  return simPublishMemo(dealId, spaceKey);
}
