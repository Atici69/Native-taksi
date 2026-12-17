import assert from "node:assert/strict";
import test from "node:test";
import {
  topUpDriverWallet,
  type WalletTopUpCommand,
  type WalletTopUpRepository,
  type WalletTopUpReceipt,
  type WalletTopUpTransaction,
} from "./top-up.js";

const command: WalletTopUpCommand = {
  dealerId: "dealer-1",
  driverId: "driver-1",
  amountMinor: 25000,
  idempotencyKey: "dealer-topup-0001",
  externalReference: "cash-receipt-0001",
};
const auth = { actorId: "dealer-1", roles: ["dealer"] as const, permission: "wallet:top_up" as const };

function repository(options: {
  existing?: WalletTopUpReceipt | null;
  existingAfterLock?: WalletTopUpReceipt | null;
  assigned?: boolean;
  approved?: boolean;
  balance?: number;
} = {}): WalletTopUpRepository {
  let idempotencyLookups = 0;
  const tx: WalletTopUpTransaction = {
    findTopUpByIdempotencyKey: async () => {
      idempotencyLookups++;
      return idempotencyLookups === 1
        ? options.existing ?? null
        : options.existingAfterLock ?? options.existing ?? null;
    },
    hasActiveDealerAssignment: async () => options.assigned ?? true,
    isDriverAndVehicleApproved: async () => options.approved ?? true,
    getDealerAvailableBalanceForUpdate: async () => options.balance ?? 100000,
    postBalancedTopUp: async (input) => ({
      journalId: "journal-1",
      dealerId: input.dealerId,
      driverId: input.driverId,
      amountMinor: input.amountMinor,
      externalReference: input.externalReference,
    }),
  };
  return { transaction: async (work) => work(tx) };
}

test("dealer can top up an assigned approved driver within available balance", async () => {
  const result = await topUpDriverWallet(command, auth, repository());
  assert.equal(result.replayed, false);
  assert.equal(result.receipt.amountMinor, 25000);
});

test("same idempotency command returns existing receipt without double posting", async () => {
  const existing = {
    journalId: "journal-existing",
    dealerId: command.dealerId,
    driverId: command.driverId,
    amountMinor: command.amountMinor,
    externalReference: command.externalReference,
  };
  const result = await topUpDriverWallet(command, auth, repository({ existing }));
  assert.equal(result.replayed, true);
  assert.equal(result.receipt.journalId, "journal-existing");
});

test("rechecks idempotency after the dealer balance lock", async () => {
  const existing = {
    journalId: "journal-race-winner",
    dealerId: command.dealerId,
    driverId: command.driverId,
    amountMinor: command.amountMinor,
    externalReference: command.externalReference,
  };
  const result = await topUpDriverWallet(command, auth, repository({ existingAfterLock: existing }));
  assert.equal(result.replayed, true);
  assert.equal(result.receipt.journalId, "journal-race-winner");
});

test("dealer cannot fund unassigned or unapproved driver", async () => {
  await assert.rejects(topUpDriverWallet(command, auth, repository({ assigned: false })), /Forbidden/);
  await assert.rejects(topUpDriverWallet(command, auth, repository({ approved: false })), /approved driver/);
});

test("top-up refuses insufficient dealer balance and mismatched idempotency payload", async () => {
  await assert.rejects(topUpDriverWallet(command, auth, repository({ balance: 1000 })), /insufficient/);
  const existing = {
    journalId: "journal-existing",
    dealerId: command.dealerId,
    driverId: command.driverId,
    amountMinor: 100,
    externalReference: command.externalReference,
  };
  await assert.rejects(topUpDriverWallet(command, auth, repository({ existing })), /different top-up/);
});

test("unauthorized actor cannot replay an existing top-up idempotency key", async () => {
  const existing = {
    journalId: "journal-existing",
    dealerId: command.dealerId,
    driverId: command.driverId,
    amountMinor: command.amountMinor,
    externalReference: command.externalReference,
  };
  await assert.rejects(topUpDriverWallet(command, {
    actorId: "dealer-1", roles: ["passenger"], permission: "wallet:top_up",
  }, repository({ existing })), /dealer or system administrator/);
});

test("authenticated dealer identity must match command dealer", async () => {
  await assert.rejects(topUpDriverWallet(command, {
    actorId: "other-dealer", roles: ["dealer"], permission: "wallet:top_up",
  }, repository()), /does not match/);
});
