import type {
  ApprovalDagReport,
  ApprovalGateNode,
  ClauseFlag,
  ClauseScanReport,
  CounterOfferOption,
  CounterOfferPlaybookLabel,
  DealRecord,
  DealVerdict,
  DepartmentGate,
  MemoArtifact,
  ParetoOptimizationReport,
  PaymentTerms,
  RiskAssessment,
  RiskBand,
  ScannedClauseMatch,
  SlaStatus
} from '../../../src/domain/types';

export type {
  ApprovalDagReport,
  ApprovalGateNode,
  ClauseFlag,
  ClauseScanReport,
  CounterOfferOption,
  CounterOfferPlaybookLabel,
  DealRecord,
  DealVerdict,
  DepartmentGate,
  MemoArtifact,
  ParetoOptimizationReport,
  PaymentTerms,
  RiskAssessment,
  RiskBand,
  ScannedClauseMatch,
  SlaStatus
};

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

export interface ConfluencePublishResult {
  published: boolean;
  simulated: boolean;
  pageUrl?: string;
  degradedReason?: string;
  memo: MemoArtifact;
}

export interface CreateDealPayload {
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

export interface HostContext {
  isPanel: boolean;
  issueKey?: string;
  colorMode: 'light' | 'dark';
}
