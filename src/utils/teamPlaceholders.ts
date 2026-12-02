import { AuthUser, PositionType, TeamMember } from '../types/logistics';

export function buildDefaultPhotoSvg(fullName: string): string {
  const initials = (fullName || 'NT')
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'NT';

  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" fill="#0284c7"/><text x="80" y="92" font-family="Arial" font-size="36" font-weight="bold" fill="#fff" text-anchor="middle">${initials}</text></svg>`
  )}`;
}

export function buildDefaultCompanyIdSvg(fullName: string, position: PositionType): string {
  const safeName = (fullName || 'NTI Personnel').replace(/[<>&"]/g, '');
  const safePos = (position || 'Driver').replace(/[<>&"]/g, '');
  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180" viewBox="0 0 300 180"><rect width="300" height="180" rx="10" fill="#1e293b"/><text x="20" y="40" font-family="Arial" font-size="14" font-weight="bold" fill="#38bdf8">NTI LOGISTICS COMPANY ID</text><text x="20" y="84" font-family="Arial" font-size="16" fill="#fff">${safeName}</text><text x="20" y="114" font-family="Arial" font-size="12" fill="#94a3b8">${safePos}</text></svg>`
  )}`;
}

export function buildDefaultGovIdSvg(fullName: string, govIdType: string): string {
  const safeName = (fullName || 'NTI Personnel').replace(/[<>&"]/g, '');
  const safeType = (govIdType || "Driver's License").replace(/[<>&"]/g, '');
  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180" viewBox="0 0 300 180"><rect width="300" height="180" rx="10" fill="#065f46"/><text x="20" y="40" font-family="Arial" font-size="14" font-weight="bold" fill="#a7f3d0">GOVERNMENT ISSUED ID</text><text x="20" y="84" font-family="Arial" font-size="16" fill="#fff">${safeName}</text><text x="20" y="114" font-family="Arial" font-size="12" fill="#94a3b8">${safeType}</text></svg>`
  )}`;
}

export function getRegisteredTeamMemberId(userId: string): string {
  const cleaned = (userId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 110);
  return `reg-${cleaned || Date.now()}`;
}

export function getGmailTeamMemberId(uid: string): string {
  const cleaned = (uid || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 110);
  return `gmail-${cleaned || Date.now()}`;
}

export function createTeamMemberFromRegisteredUser(user: AuthUser): TeamMember {
  const govIdType = "Driver's License";
  const upperName = (user.fullName || '').trim().toUpperCase();
  return {
    id: getRegisteredTeamMemberId(user.id),
    fullName: upperName,
    position: user.position,
    contactNumber: '',
    photoRef: buildDefaultPhotoSvg(upperName),
    companyId: buildDefaultCompanyIdSvg(upperName, user.position),
    validGovId: buildDefaultGovIdSvg(upperName, govIdType),
    govIdType,
    vehicleAssigned: '',
    notes: `Registered portal user (@${user.username})`,
    registeredUserId: user.id,
    username: user.username,
    email: user.email,
    createdAt: (user.createdAt || new Date().toISOString()).slice(0, 10),
  };
}

export function createTeamMemberFromGmailUser(user: {
  uid: string;
  email: string;
  displayName?: string | null;
  photoURL?: string | null;
}): TeamMember {
  const gmailLower = user.email.trim().toLowerCase();
  const emailPrefix = gmailLower.split('@')[0] || 'personnel';
  const rawName = (user.displayName || '').trim() || emailPrefix;
  const upperName = rawName.toUpperCase();
  const position: PositionType = 'Driver';
  const govIdType = "Driver's License";
  const photoUrl = (user.photoURL || '').trim();

  return {
    id: getGmailTeamMemberId(user.uid),
    fullName: upperName,
    position,
    contactNumber: '',
    photoRef: photoUrl || buildDefaultPhotoSvg(upperName),
    companyId: buildDefaultCompanyIdSvg(upperName, position),
    validGovId: buildDefaultGovIdSvg(upperName, govIdType),
    govIdType,
    vehicleAssigned: '',
    notes: `GMAIL SIGN-IN (${gmailLower})`,
    registeredUserId: user.uid,
    username: emailPrefix,
    email: gmailLower,
    createdAt: new Date().toISOString().slice(0, 10),
  };
}
