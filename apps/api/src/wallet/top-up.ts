import { assertAuthorized, type AuthorizationContext } from "../access/authorization.js";

export interface WalletTopUpCommand {
  dealerId: string;
  driverId: string;
  amountMinor: number;
  idempotencyKey: string;
  externalReference: string;
}

export interface WalletTopUpReceipt {
  journalId: string;
  dealerId: string;
  driverId: string;
  amountMinor: number;
  externalReference: string;
}

export interface WalletTopUpTransaction {
  findTopUpByIdempotencyKey(key: string): Promise<WalletTopUpReceipt | null>;
  hasActiveDealerAssignment(dealerId: string, driverId: string): Promise<boolean>;
  isDriverAndVehicleApproved(driverId: string): Promise<boolean>;
  getDealerAvailableBalanceForUpdate(dealerId: string): Promise<number>;
  postBalancedTopUp(command: WalletTopUpCommand): Promise<WalletTopUpReceipt>;
}

export interface WalletTopUpRepository {
  transaction<T>(work: (tx: WalletTopUpTransaction) => Promise<T>): Promise<T>;
}

export async function topUpDriverWallet(
  command: WalletTopUpCommand,
  authorization: AuthorizationContext,
  repository: WalletTopUpRepository,
): Promise<{ receipt: WalletTopUpReceipt; replayed: boolean }> {
  if (!command.dealerId.trim() || !command.driverId.trim() ||
    !command.idempotencyKey.trim() || command.idempotencyKey.length > 128 ||
    !command.externalReference.trim() || command.externalReference.length > 160 ||
    !Number.isSafeInteger(command.amountMinor) || command.amountMinor <= 0) {
    throw new TypeError("Wallet top-up command is invalid.");
  }
  if (authorization.actorId !== command.dealerId) {
    throw new Error("Dealer identity does not match the authenticated actor.");
  }
  if (!authorization.roles.includes("dealer") && !authorization.roles.includes("system_admin")) {
    throw new Error("Forbidden: dealer or system administrator role is required.");
  }

  return repository.transaction(async (tx) => {
    const existing = await tx.findTopUpByIdempotencyKey(command.idempotencyKey);
    if (existing) {
      const sameCommand = existing.dealerId === command.dealerId &&
        existing.driverId === command.driverId &&
        existing.amountMinor === command.amountMinor &&
        existing.externalReference === command.externalReference;
      if (!sameCommand) throw new Error("Idempotency key was already used for a different top-up.");
      return { receipt: existing, replayed: true };
    }

    const assigned = await tx.hasActiveDealerAssignment(command.dealerId, command.driverId);
    assertAuthorized({
      ...authorization,
      permission: "wallet:top_up",
      resourceOwnerId: command.driverId,
      assignedDriverIds: assigned ? [command.driverId] : [],
    });
    if (!await tx.isDriverAndVehicleApproved(command.driverId)) {
      throw new Error("Only an approved driver with an approved vehicle can receive wallet funds.");
    }

    const dealerBalance = await tx.getDealerAvailableBalanceForUpdate(command.dealerId);

    // Re-check after acquiring the dealer account lock. A concurrent retry may
    // have posted the same idempotency key while this transaction was waiting.
    const existingAfterLock = await tx.findTopUpByIdempotencyKey(command.idempotencyKey);
    if (existingAfterLock) {
      const sameCommand = existingAfterLock.dealerId === command.dealerId &&
        existingAfterLock.driverId === command.driverId &&
        existingAfterLock.amountMinor === command.amountMinor &&
        existingAfterLock.externalReference === command.externalReference;
      if (!sameCommand) throw new Error("Idempotency key was already used for a different top-up.");
      return { receipt: existingAfterLock, replayed: true };
    }

    if (!Number.isSafeInteger(dealerBalance) || dealerBalance < command.amountMinor) {
      throw new Error("Dealer wallet has insufficient available balance.");
    }

    const receipt = await tx.postBalancedTopUp(command);
    return { receipt, replayed: false };
  });
}
