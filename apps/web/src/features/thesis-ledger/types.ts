export type ThesisStatus = "Draft" | "Active" | "Under Review" | "Invalidated" | "Closed";
export type EvidenceClassification = "Supporting" | "Contradicting" | "Neutral";
export type EvidenceReliability = "Unverified" | "Corroborated" | "Verified" | "Disputed";
export type PredictionOutcome =
  | "Pending"
  | "Confirmed"
  | "Partially Confirmed"
  | "Rejected"
  | "Unresolved";
export type PredictionDirection = "Above" | "Below" | "Equals" | "Increases" | "Decreases";
export type DecisionType = "Maintain thesis" | "Strengthen thesis" | "Weaken thesis" | "Invalidate thesis" | "Close thesis";

export interface ThesisEvidence {
  id: string;
  description: string;
  sourceName: string;
  sourceUrl: string;
  sourceReference: string;
  publicationDate: string;
  retrievedAt: string;
  observationDate: string;
  classification: EvidenceClassification;
  reliability: EvidenceReliability;
  metricReference: string;
  commentary: string;
  addedBy: string;
  addedAt: string;
}

export interface ThesisPrediction {
  id: string;
  statement: string;
  metric: string;
  unit: string;
  currency: string;
  baselineValue: string;
  targetValue: string;
  direction: PredictionDirection;
  evaluationDate: string;
  evidenceIds: string[];
  author: string;
  registeredAt: string;
  outcome: PredictionOutcome;
  outcomeValue: string;
  outcomeEvaluatedAt: string;
  outcomeCommentary: string;
  revisions: Array<{
    id: string;
    revisionNumber: number;
    changedAt: string;
    reason: string;
    snapshot: Omit<ThesisPrediction, "revisions">;
  }>;
}

export interface ThesisDecision {
  id: string;
  decision: DecisionType;
  decidedAt: string;
  explanation: string;
  evidenceIds: string[];
  actor: string;
}

export interface InvestmentThesis {
  id: string;
  companyId: string;
  instrument: string;
  currency: string;
  title: string;
  bullCase: string;
  bearCase: string;
  rationale: string;
  horizon: string;
  assumptions: string[];
  risksAndCatalysts: string[];
  status: ThesisStatus;
  author: string;
  createdAt: string;
  updatedAt: string;
  evidence: ThesisEvidence[];
  predictions: ThesisPrediction[];
  decisions: ThesisDecision[];
  revisions: Array<{
    id: string;
    revisionNumber: number;
    changedAt: string;
    author: string;
    summary: string;
  }>;
}

export interface LedgerDraft {
  companyId: string;
  instrument: string;
  currency: string;
  title: string;
  bullCase: string;
  bearCase: string;
  rationale: string;
  horizon: string;
  assumptions: string;
  risksAndCatalysts: string;
  status: ThesisStatus;
  author: string;
}
