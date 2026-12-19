import assert from "node:assert/strict";
import test from "node:test";
import { createPassengerProfileSchema, submitDriverApplicationSchema } from "./schemas.js";
import { assertDriverEligible, DriverApplication } from "./driver-application.js";

test("passenger profile accepts E.164 phone and supported language", () => {
  const result = createPassengerProfileSchema.parse({ phoneE164: "+905551112233", preferredLanguage: "tr" });
  assert.equal(result.preferredLanguage, "tr");
});

test("passenger profile rejects local-format phone numbers and unknown languages", () => {
  assert.equal(createPassengerProfileSchema.safeParse({ phoneE164: "05551112233" }).success, false);
  assert.equal(createPassengerProfileSchema.safeParse({ phoneE164: "+905551112233", preferredLanguage: "de" }).success, false);
});

test("driver application submission requires valid vehicle and document references", () => {
  const valid = submitDriverApplicationSchema.safeParse({
    legalName: "Test Driver",
    vehicle: { plateNumber: "34ABC123", make: "Example", model: "Taxi", modelYear: 2022 },
    documentReferences: ["00000000-0000-4000-8000-000000000001"],
  });
  assert.equal(valid.success, true);
  assert.equal(submitDriverApplicationSchema.safeParse({
    legalName: "A",
    vehicle: { plateNumber: "34ABC123", make: "Example", model: "Taxi" },
    documentReferences: [],
  }).success, false);
});

test("driver mode and dispatch eligibility require explicit approval", () => {
  const application = new DriverApplication("app-1", "user-1", "submitted");
  assert.equal(application.mayUseDriverMode, false);
  assert.throws(() => assertDriverEligible(application.status));
  const approved = application.transitionTo("under_review").transitionTo("approved");
  assert.equal(approved.canReceiveRideRequests, true);
  assert.doesNotThrow(() => assertDriverEligible(approved.status));
});

test("driver application rejects illegal lifecycle transitions", () => {
  const draft = new DriverApplication("app-2", "user-2", "draft");
  assert.throws(() => draft.transitionTo("approved"), /Invalid driver application transition/);
});
