# Security Specification & Payload TDD (`NTI Logistics Operations`)

## 1. Data Invariants
1. All documents in `/teamMembers/{memberId}`, `/deliveryRoutes/{routeId}`, and `/companies/{companyId}` belong strictly to `workspaceId == 'nti-logistics-main'`.
2. Every read/write requires an authenticated Google user with `request.auth.token.email_verified == true`.
3. `id`, `workspaceId`, and `createdAt` are immutable once created, and `id` must match `^[a-zA-Z0-9_\-]+$` (1–128 chars) and equal the path document ID.
4. `updatedByUid` must always equal `request.auth.uid`.
5. Only Operations Admins (`ntilogisticsops@gmail.com`, `spadeandclubs@gmail.com`, or `/admins/{uid}`) may delete records, create/update/delete `/companies/{companyId}` records, mutate Admin Clearance / Collection Clearance endorsement fields, or reassign a TeamMember's `position` or `registeredUserId`/`username`/`email` linkage.
6. Non-admin crew members can only update operational dispatch fields (`remarks`, `delayedReason`, `driverTimeIn`, `driverTimeOut`, `staffTimeIn`, `staffTimeOut`, `timeIn`, `timeOut`, `kmBattType`, `kmBattValue`, `deliveryPictures`, `uploadedDocuments`, `receivedReleasedBy`, `notes`, `updatedAt`, `updatedByUid`) or upload personnel credential photos (`photoRef`, `companyId`, `companyIdBack`, `validGovId`, `validGovIdBack`).

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/write**: `auth == null` on `/deliveryRoutes/route-1` or `/companies/comp-1` -> Denied.
2. **Unverified email spoofing**: `auth.token.email == 'ntilogisticsops@gmail.com'` with `email_verified == false` -> Denied.
3. **Ghost / Shadow field injection on create**: Route or Company create including `isAdminOverride: true` -> Denied by `keys().hasOnly(...)`.
4. **Ghost / Shadow field injection on update**: Route or Company update including unexpected `systemFlag: 'bypass'` -> Denied by validation helper + `affectedKeys().hasOnly(...)`.
5. **Identity spoofing**: Setting `updatedByUid` to another user's UID -> Denied (`updatedByUid == request.auth.uid`).
6. **ID poisoning**: Document ID `../../etc/passwd` or >128 chars -> Denied by `isValidId`.
7. **ID mismatch**: Creating `/companies/comp-A` with payload `id: 'comp-B'` -> Denied (`data.id == companyId`).
8. **Immutable field mutation**: Updating `createdAt` or `workspaceId` on existing route or company -> Denied.
9. **Unauthorized Admin Clearance or Company DB mutation**: Non-admin crew updating `endorsedDocsTo` or writing to `/companies/{companyId}` -> Denied.
10. **Unauthorized Delete**: Non-admin crew deleting a route, company, or team member -> Denied (`isAdmin()`).
11. **Oversized string / Denial of Wallet**: Setting `companyName` to >300 chars, `contactNumber1` to >64 chars, or `notes` to >2000 chars -> Denied by `.size()` checks.
12. **Blanket workspace escape**: Querying or writing `workspaceId: 'other-tenant'` -> Denied (`workspaceId == 'nti-logistics-main'`).
