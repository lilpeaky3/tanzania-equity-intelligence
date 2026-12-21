import type { BuyHoldSellRecommendationRequest } from "@/lib/calculation-api";
import type { IssuerReportRecord } from "@/features/issuer-reports/issuer-report-api";
import { toRequest, type Draft } from "./recommendation-draft";
import { assessRecommendationIntegrity, type IntegrityAssessment } from "./recommendation-integrity";

export interface Submission {
  /** Present only when every check passed and the request can be sent. */
  request: BuyHoldSellRecommendationRequest | null;
  /** Everything that stops the submission, in the order a user should fix it. */
  problems: string[];
  assessment: IntegrityAssessment;
}

/**
 * Decides, in one place, whether the form can be sent and, if not, why. Returns every
 * problem at once so the user is never sent round the form one error at a time, and so a
 * click always has a visible result.
 */
export function prepareSubmission(report: IssuerReportRecord | undefined, draft: Draft): Submission {
  if (!report) {
    return {
      request: null,
      problems: ["Select an authorized issuer report."],
      assessment: assessRecommendationIntegrity(draft, ""),
    };
  }
  const assessment = assessRecommendationIntegrity(draft, report.issuer_code);
  const problems: string[] = assessment.blocking.map(issue => issue.message);

  // A calculated fair value needs its market price; a DCF/DDM never supplies one.
  if (draft.fairValue && !draft.currentSharePrice) {
    problems.push(
      "Add the current share price. A DCF or DDM gives a fair value but not a market price; load it from Market Intelligence or enter a sourced price below.",
    );
  }

  let request: BuyHoldSellRecommendationRequest | null = null;
  try {
    request = toRequest(report, draft);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "The inputs could not be turned into a request.";
    // The price case above already explains this more helpfully.
    if (!(draft.fairValue && !draft.currentSharePrice)) problems.push(message);
  }
  return { request: problems.length ? null : request, problems, assessment };
}
