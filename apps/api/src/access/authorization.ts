export type PlatformRole =
  | "passenger"
  | "driver"
  | "dealer"
  | "support"
  | "operations"
  | "finance"
  | "system_admin";

export type Permission =
  | "profile:manage_own"
  | "rides:create"
  | "rides:read_own"
  | "rides:accept"
  | "location:publish"
  | "wallet:read_own"
  | "wallet:top_up"
  | "wallet:read_all"
  | "wallet:reconcile"
  | "dealer:read_own"
  | "reports:read_own"
  | "drivers:review"
  | "rides:read_all"
  | "support:manage"
  | "tariffs:manage";

const grants: Readonly<Record<Exclude<PlatformRole, "system_admin">, readonly Permission[]>> = {
  passenger: ["profile:manage_own", "rides:create", "rides:read_own"],
  driver: ["profile:manage_own", "rides:read_own", "rides:accept", "location:publish", "wallet:read_own"],
  dealer: ["profile:manage_own", "wallet:top_up", "dealer:read_own", "reports:read_own"],
  support: ["profile:manage_own", "support:manage", "rides:read_all"],
  operations: ["profile:manage_own", "drivers:review", "rides:read_all"],
  finance: ["profile:manage_own", "wallet:read_all", "wallet:reconcile"],
};

export interface AuthorizationContext {
  actorId: string;
  roles: readonly PlatformRole[];
  permission: Permission;
  resourceOwnerId?: string;
  assignedDriverIds?: readonly string[];
}

export function isAuthorized(context: AuthorizationContext): boolean {
  if (!context.actorId.trim()) return false;
  if (context.roles.includes("system_admin")) return true;

  const roleGranted = context.roles.some((role) =>
    role !== "system_admin" && grants[role].includes(context.permission)
  );
  if (!roleGranted) return false;

  if (context.permission === "wallet:top_up") {
    return Boolean(
      context.resourceOwnerId &&
      context.assignedDriverIds?.includes(context.resourceOwnerId)
    );
  }

  if (context.permission.endsWith(":read_own") ||
    context.permission === "profile:manage_own" ||
    context.permission === "dealer:read_own" ||
    context.permission === "reports:read_own") {
    return !context.resourceOwnerId || context.resourceOwnerId === context.actorId;
  }

  return true;
}

export function assertAuthorized(context: AuthorizationContext): void {
  if (!isAuthorized(context)) {
    throw new Error("Forbidden: actor lacks the required role or resource scope.");
  }
}
