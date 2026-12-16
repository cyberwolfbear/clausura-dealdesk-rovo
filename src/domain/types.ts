export type DepartmentGate =
  | 'SALES_OPS'
  | 'FINANCE'
  | 'LEGAL'
  | 'INFOSEC'
  | 'VP_DEAL_DESK';

export type PaymentTerms = 'NET_30' | 'NET_60' | 'NET_90';

export type ClauseFlag =
  | 'UNCAPPED_LIABILITY'
  | 'CUSTOM_INDEMNITY'
  | 'CUSTOM_DPA'
  | 'DATA_RESIDENCY_EU_ONLY'
  | 'AUTO_RENEWAL_OPTOUT'
  | 'NON_STANDARD_SLA';

export type RiskBand = 'LOW' | 'MODERATE' | 'ELEVATED' | 'CRITICAL';

export type GateState = 'LOCKED' | 'READY' | 'APPROVED' | 'REJECTED';

export type SlaStatus = 'ON_TRACK' | 'AT_RISK' | 'BREACHED';

export type DealVerdict = 'APPROVED_FOR_SIGNATURE' | 'IN_REVIEW' | 'BLOCKED_REJECTED';

export interface GateDecision {
  department: DepartmentGate;
  decision: 'APPROVED' | 'REJECTED';
  actorId: string;
  actorName: string;
  rationale: string;
  decidedAt: string;
}

export interface DealRecord {
  id: string;
  issueKey: string;
  customerName: string;
  contractTitle: string;
  segment: 'ENTERPRISE' | 'MID_MARKET' | 'STRATEGIC';
  acvUsd: number;
  termMonths: number;
  discountPercent: number;
  paymentTerms: PaymentTerms;
  clauseFlags: ClauseFlag[];
  slaTargetHours: number;
  submittedAt: string;
  updatedAt: string;
  ownerName: string;
  decisions: GateDecision[];
  confluenceMemoUrl?: string;
}

export interface RiskFactorBreakdown {
  code: string;
  label: string;
  points: number;
  policyTrigger: string;
}

export interface RiskAssessment {
  score: number;
  band: RiskBand;
  factors: RiskFactorBreakdown[];
}

export interface ApprovalGateNode {
  department: DepartmentGate;
  label: string;
  required: boolean;
  dependencies: DepartmentGate[];
  state: GateState;
  decision?: GateDecision;
  triggerReason: string;
  durationHours: number;
  esHours: number;
  efHours: number;
  lsHours: number;
  lfHours: number;
  slackHours: number;
  isCriticalPath: boolean;
}

export interface ApprovalDagReport {
  verdict: DealVerdict;
  gates: ApprovalGateNode[];
  readyGates: DepartmentGate[];
  completedCount: number;
  requiredCount: number;
  slaStatus: SlaStatus;
  elapsedHours: number;
  remainingHours: number;
  criticalPathRemainingHours: number;
  projectedSlaBreachHours: number;
}

export interface MemoArtifact {
  title: string;
  markdown: string;
  adf: Record<string, unknown>;
  digestHash: string;
}

export type CounterOfferPlaybookLabel =
  | 'Fastest to Signature'
  | 'Bypass VP Deal Desk'
  | 'Max Margin Preservation'
  | 'Pareto Frontier';

export interface CounterOfferOption {
  id: string;
  label: CounterOfferPlaybookLabel;
  discountPercent: number;
  paymentTerms: PaymentTerms;
  clauseFlags: ClauseFlag[];
  removedFlags: ClauseFlag[];
  riskScore: number;
  riskDelta: number;
  eliminatedGates: DepartmentGate[];
  remainingGates: DepartmentGate[];
  criticalPathHoursSaved: number;
  projectedCriticalPathHours: number;
  economicYieldUsd: number;
  frictionScore: number;
  summary: string;
}

export interface ParetoOptimizationReport {
  baselineRiskScore: number;
  baselineCriticalPathHours: number;
  baselineGates: DepartmentGate[];
  statesEvaluated: number;
  computeMs: number;
  playbooks: CounterOfferOption[];
  frontier: CounterOfferOption[];
}

export interface ScannedClauseMatch {
  flag: ClauseFlag;
  label: string;
  start: number;
  end: number;
  matchedText: string;
  policyCitation: string;
  fallbackClause: string;
  riskPoints: number;
}

export interface ClauseScanReport {
  text: string;
  matches: ScannedClauseMatch[];
  detectedFlags: ClauseFlag[];
  detectedAcvUsd?: number;
  detectedDiscountPercent?: number;
  detectedPaymentTerms?: PaymentTerms;
  safeMentions: string[];
  computeMs: number;
}
