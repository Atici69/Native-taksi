export type DriverApplicationStatus =
  | "draft"
  | "submitted"
  | "under_review"
  | "approved"
  | "rejected"
  | "suspended";

const transitions: Readonly<Record<DriverApplicationStatus, readonly DriverApplicationStatus[]>> = {
  draft: ["submitted"],
  submitted: ["under_review", "rejected"],
  under_review: ["approved", "rejected"],
  approved: ["suspended"],
  rejected: ["draft"],
  suspended: ["under_review", "rejected"],
};

export class DriverApplication {
  constructor(
    readonly id: string,
    readonly userId: string,
    readonly status: DriverApplicationStatus,
  ) {
    if (!id.trim() || !userId.trim()) {
      throw new TypeError("Application and user identifiers are required.");
    }
  }

  transitionTo(next: DriverApplicationStatus): DriverApplication {
    if (!transitions[this.status].includes(next)) {
      throw new Error(`Invalid driver application transition: ${this.status} -> ${next}`);
    }
    return new DriverApplication(this.id, this.userId, next);
  }

  get canReceiveRideRequests(): boolean {
    return this.status === "approved";
  }

  get mayUseDriverMode(): boolean {
    return this.status === "approved";
  }
}

export function assertDriverEligible(status: DriverApplicationStatus): void {
  if (status !== "approved") {
    throw new Error("Driver account is not approved for driver-mode operations.");
  }
}
