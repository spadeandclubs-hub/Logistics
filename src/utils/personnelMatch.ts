import { DeliveryRoute, TeamMember, UserRolePosition } from '../types/logistics';

/**
 * Normalizes a personnel full name for reliable matching between login profiles
 * and team/route records (ignoring quoted nicknames like "Rody" and punctuation).
 */
export function normalizePersonName(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/["'“”‘’][^"'“”‘’]+["'“”‘’]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function personNamesMatch(userFullName?: string, targetName?: string): boolean {
  const a = normalizePersonName(userFullName);
  const b = normalizePersonName(targetName);
  if (!a || !b) return false;
  if (a === b) return true;

  const aTokens = a.split(' ').filter(Boolean);
  const bTokens = b.split(' ').filter(Boolean);
  if (aTokens.length >= 2 && bTokens.length >= 2) {
    return (
      aTokens.every((t) => bTokens.includes(t)) ||
      bTokens.every((t) => aTokens.includes(t))
    );
  }
  return false;
}

export function getMatchedTeamMemberIds(
  userFullName: string | undefined,
  teamMembers: TeamMember[],
  options?: { userId?: string; username?: string; email?: string }
): Set<string> {
  const ids = new Set<string>();
  const targetUserId = options?.userId?.trim();
  const targetUsername = options?.username?.trim().toLowerCase();
  const targetEmail = options?.email?.trim().toLowerCase();

  teamMembers.forEach((m) => {
    if (targetUserId && m.registeredUserId && m.registeredUserId === targetUserId) {
      ids.add(m.id);
      return;
    }
    if (targetUsername && m.username && m.username.trim().toLowerCase() === targetUsername) {
      ids.add(m.id);
      return;
    }
    if (targetEmail && m.email && m.email.trim().toLowerCase() === targetEmail) {
      ids.add(m.id);
      return;
    }
    if (userFullName && userFullName.trim() && personNamesMatch(userFullName, m.fullName)) {
      ids.add(m.id);
    }
  });
  return ids;
}

export function isUserAssignedAsDriver(
  route: DeliveryRoute,
  userFullName: string | undefined,
  matchedMemberIds: Set<string>
): boolean {
  return (
    (Boolean(route.assignedDriverId) && matchedMemberIds.has(route.assignedDriverId)) ||
    personNamesMatch(userFullName, route.assignedDriverName)
  );
}

export function isUserAssignedAsStaff(
  route: DeliveryRoute,
  userFullName: string | undefined,
  matchedMemberIds: Set<string>
): boolean {
  return (
    (Boolean(route.assignedStaffId) && matchedMemberIds.has(route.assignedStaffId)) ||
    personNamesMatch(userFullName, route.assignedStaffName)
  );
}

export function isRouteAssignedToUser(
  route: DeliveryRoute,
  userFullName: string | undefined,
  matchedMemberIds: Set<string>,
  rolePosition: UserRolePosition
): boolean {
  const isAssignedDriver = isUserAssignedAsDriver(route, userFullName, matchedMemberIds);
  const isAssignedStaff = isUserAssignedAsStaff(route, userFullName, matchedMemberIds);

  if (rolePosition === 'Driver') {
    return isAssignedDriver;
  }
  if (rolePosition === 'Del. Staff') {
    return isAssignedStaff;
  }
  if (rolePosition === 'Hybrid') {
    return isAssignedDriver || isAssignedStaff;
  }
  return true;
}
