import assert from "node:assert/strict";
import test from "node:test";
import { accountBalanceMinor, validateJournal, type LedgerEntryInput } from "./ledger.js";

const balancedEntries: LedgerEntryInput[] = [
  { accountId: "dealer-clearing", direction: "debit", amountMinor: 50000, currency: "TRY" },
  { accountId: "driver-wallet", direction: "credit", amountMinor: 50000, currency: "TRY" },
];

test("journal accepts balanced integer minor-unit entries", () => {
  const journal = validateJournal({
    idempotencyKey: "dealer-load-2026-0001",
    eventType: "wallet.top_up",
    externalReference: "dealer-receipt-001",
    entries: balancedEntries,
  });
  assert.equal(journal.entries.length, 2);
  assert.equal(accountBalanceMinor("driver-wallet", journal.entries), 50000);
});

test("journal rejects unbalanced, single-entry and zero-value postings", () => {
  assert.throws(() => validateJournal({
    idempotencyKey: "unbalanced-01",
    eventType: "wallet.top_up",
    entries: [
      balancedEntries[0]!,
      { ...balancedEntries[1]!, amountMinor: 49999 },
    ],
  }), /not balanced/);
  assert.throws(() => validateJournal({
    idempotencyKey: "single-01",
    eventType: "wallet.top_up",
    entries: [balancedEntries[0]!],
  }), /at least two/);
  assert.throws(() => validateJournal({
    idempotencyKey: "zero-01",
    eventType: "wallet.top_up",
    entries: [
      { ...balancedEntries[0]!, amountMinor: 0 },
      { ...balancedEntries[1]!, amountMinor: 0 },
    ],
  }), /positive safe integers/);
});

test("journal rejects non-TRY currency and malformed idempotency keys", () => {
  assert.throws(() => validateJournal({
    idempotencyKey: "currency-01",
    eventType: "wallet.top_up",
    entries: [
      balancedEntries[0]!,
      { ...balancedEntries[1]!, currency: "USD" as "TRY" },
    ],
  }), /Only TRY/);
  assert.throws(() => validateJournal({
    idempotencyKey: " ",
    eventType: "wallet.top_up",
    entries: balancedEntries,
  }), /idempotency key/);
});

test("account balance is derived from credits less debits", () => {
  const entries: LedgerEntryInput[] = [
    ...balancedEntries,
    { accountId: "driver-wallet", direction: "debit", amountMinor: 12000, currency: "TRY" },
    { accountId: "platform-revenue", direction: "credit", amountMinor: 12000, currency: "TRY" },
  ];
  assert.equal(accountBalanceMinor("driver-wallet", entries), 38000);
});
