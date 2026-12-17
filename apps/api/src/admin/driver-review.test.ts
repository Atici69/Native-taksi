import assert from "node:assert/strict";
import test from "node:test";
import { reviewDriverApplication, type DriverReviewCase } from "./driver-review.js";

const reviewCase: DriverReviewCase = {
  applicationId: "application-1",
  userId: "driver-1",
  status: "under_review",
  requiredDocuments: ["approved", "approved"],
  vehicleApproved: true,
};
const operations = {
  actorId: "operations-1",
  roles: ["operations"] as const,
  permission: "drivers:review" as const,
};

test("authorized operations can approve a fully verified driver", () => {
  const result = reviewDriverApplication(reviewCase, { decision: "approve" }, operations);
  assert.equal(result.status, "approved");
});

test("approval is blocked until every document and vehicle are approved", () => {
  assert.throws(() => reviewDriverApplication({
    ...reviewCase,
    requiredDocuments: ["approved", "pending"],
  }, { decision: "approve" }, operations), /documents/);
  assert.throws(() => reviewDriverApplication({
    ...reviewCase,
    vehicleApproved: false,
  }, { decision: "approve" }, operations), /documents/);
});

test("rejection requires a reason and finance role cannot review drivers", () => {
  assert.throws(() => reviewDriverApplication(
    reviewCase, { decision: "reject" }, operations,
  ), /rejection reason/);
  assert.equal(reviewDriverApplication(
    reviewCase, { decision: "reject", note: "Document mismatch" }, operations,
  ).status, "rejected");
  assert.throws(() => reviewDriverApplication(reviewCase, { decision: "approve" }, {
    actorId: "finance-1",
    roles: ["finance"],
    permission: "drivers:review",
  }), /Forbidden/);
});

test("applications outside review state cannot be decided", () => {
  assert.throws(() => reviewDriverApplication({
    ...reviewCase,
    status: "submitted",
  }, { decision: "approve" }, operations), /under review/);
});
