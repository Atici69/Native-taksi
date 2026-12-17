import assert from "node:assert/strict";
import test from "node:test";
import { assertAuthorized, isAuthorized } from "./authorization.js";

test("passenger and driver roles receive only their own operational permissions", () => {
  assert.equal(isAuthorized({
    actorId: "passenger-1", roles: ["passenger"], permission: "rides:create",
  }), true);
  assert.equal(isAuthorized({
    actorId: "driver-1", roles: ["driver"], permission: "rides:accept",
  }), true);
  assert.equal(isAuthorized({
    actorId: "passenger-1", roles: ["passenger"], permission: "rides:accept",
  }), false);
});

test("dealer can top up only an assigned driver", () => {
  const base = {
    actorId: "dealer-1",
    roles: ["dealer"] as const,
    permission: "wallet:top_up" as const,
    assignedDriverIds: ["driver-1"],
  };
  assert.equal(isAuthorized({ ...base, resourceOwnerId: "driver-1" }), true);
  assert.equal(isAuthorized({ ...base, resourceOwnerId: "driver-2" }), false);
  assert.equal(isAuthorized({ ...base, resourceOwnerId: undefined }), false);
});

test("finance and support permissions remain separated", () => {
  assert.equal(isAuthorized({
    actorId: "finance-1", roles: ["finance"], permission: "wallet:reconcile",
  }), true);
  assert.equal(isAuthorized({
    actorId: "support-1", roles: ["support"], permission: "wallet:reconcile",
  }), false);
  assert.equal(isAuthorized({
    actorId: "support-1", roles: ["support"], permission: "support:manage",
  }), true);
});

test("system admin override requires a valid actor identity", () => {
  assert.equal(isAuthorized({
    actorId: "admin-1", roles: ["system_admin"], permission: "tariffs:manage",
  }), true);
  assert.throws(() => assertAuthorized({
    actorId: "", roles: ["system_admin"], permission: "tariffs:manage",
  }), /Forbidden/);
});
