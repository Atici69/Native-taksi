import { assertAuthorized, type AuthorizationContext } from "../access/authorization.js";
import type { DriverApplicationStatus } from "../identity/driver-application.js";

export type ReviewableDocumentStatus = "pending" | "approved" | "rejected";

export interface DriverReviewCase {
  applicationId: string;
  userId: string;
  status: DriverApplicationStatus;
  requiredDocuments: readonly ReviewableDocumentStatus[];
  vehicleApproved: boolean;
}

export interface DriverReviewDecision {
  decision: "approve" | "reject";
  note?: string;
}

export function reviewDriverApplication(
  reviewCase: DriverReviewCase,
  decision: DriverReviewDecision,
  authorization: AuthorizationContext,
): DriverReviewCase {
  assertAuthorized({
    ...authorization,
    permission: "drivers:review",
    resourceOwnerId: reviewCase.userId,
  });

  if (reviewCase.status !== "under_review") {
    throw new Error("Only applications under review can receive a decision.");
  }
  if (decision.decision === "approve") {
    if (!reviewCase.vehicleApproved ||
      reviewCase.requiredDocuments.length === 0 ||
      reviewCase.requiredDocuments.some((status) => status !== "approved")) {
      throw new Error("All required documents and the commercial vehicle must be approved first.");
    }
    return Object.freeze({ ...reviewCase, status: "approved" });
  }
  if (!decision.note?.trim() || decision.note.trim().length > 1000) {
    throw new TypeError("A bounded rejection reason is required.");
  }
  return Object.freeze({ ...reviewCase, status: "rejected" });
}
