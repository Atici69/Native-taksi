export type LedgerDirection = "debit" | "credit";

export interface LedgerEntryInput {
  accountId: string;
  direction: LedgerDirection;
  amountMinor: number;
  currency: "TRY";
}

export interface JournalInput {
  idempotencyKey: string;
  eventType: string;
  externalReference?: string;
  entries: readonly LedgerEntryInput[];
}

export interface ValidatedJournal {
  readonly idempotencyKey: string;
  readonly eventType: string;
  readonly externalReference?: string;
  readonly entries: readonly Readonly<LedgerEntryInput>[];
}

export function validateJournal(input: JournalInput): ValidatedJournal {
  if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 128) {
    throw new TypeError("A bounded idempotency key is required.");
  }
  if (!/^[a-z][a-z0-9_.-]{1,79}$/.test(input.eventType)) {
    throw new TypeError("Journal event type is invalid.");
  }
  if (input.externalReference !== undefined &&
    (!input.externalReference.trim() || input.externalReference.length > 160)) {
    throw new TypeError("External reference is invalid.");
  }
  if (input.entries.length < 2) {
    throw new TypeError("A journal must contain at least two entries.");
  }

  let debits = 0;
  let credits = 0;
  const entries = input.entries.map((entry) => {
    if (!entry.accountId.trim()) throw new TypeError("Ledger account is required.");
    if (!Number.isSafeInteger(entry.amountMinor) || entry.amountMinor <= 0) {
      throw new RangeError("Ledger amounts must be positive safe integers in minor units.");
    }
    if (entry.currency !== "TRY") throw new TypeError("Only TRY ledger entries are enabled.");
    if (entry.direction === "debit") debits += entry.amountMinor;
    else if (entry.direction === "credit") credits += entry.amountMinor;
    else throw new TypeError("Ledger direction is invalid.");
    return Object.freeze({ ...entry });
  });

  if (!Number.isSafeInteger(debits) || !Number.isSafeInteger(credits) || debits !== credits) {
    throw new Error("Journal is not balanced.");
  }

  return Object.freeze({
    idempotencyKey: input.idempotencyKey,
    eventType: input.eventType,
    ...(input.externalReference ? { externalReference: input.externalReference } : {}),
    entries: Object.freeze(entries),
  });
}

export function accountBalanceMinor(
  accountId: string,
  entries: readonly LedgerEntryInput[],
): number {
  let balance = 0;
  for (const entry of entries) {
    if (entry.accountId !== accountId) continue;
    balance += entry.direction === "credit" ? entry.amountMinor : -entry.amountMinor;
  }
  if (!Number.isSafeInteger(balance)) throw new RangeError("Ledger balance exceeds safe integer range.");
  return balance;
}
