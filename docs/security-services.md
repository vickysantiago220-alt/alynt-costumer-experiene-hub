# Security and tenant services

## Request identity

`identityFromRequest` accepts only the signed `ceh_session` cookie. It does not read a
user ID or role from headers, query parameters, or JSON. Session signatures use
`AUTH_SECRET` (at least 32 bytes), an issue time, and a maximum 12-hour expiry. Login,
logout, and session-profile endpoints are implemented. Passwords use bcryptjs; the
provisioning service stores only a bcrypt hash. There is no public signup route or demo
account. Configure a random `AUTH_SECRET` in deployment; do not commit it.

## Roles and consolidated view

- Victória: provision an authenticated account with active `ADMIN` Memberships in both
  company records.
- Matheus: provision an authenticated account with active `DIRECTOR` Memberships in both
  company records.
- Each company manager: active `ANALYST` Membership only in their company.
- Consolidated reports require an active `ADMIN`, `DIRECTOR`, or `OWNER` Membership for both slugs
  `evolutionsoft` and `evolution-mkt`.

These are provisioning rules, not hard-coded people. No users were created and no
credential values were added.

## Tenant services and APIs

The service methods accept an opaque `TenantContext` created only after active
Membership lookup. Tenant filters come from that context. A requested company ID is a
selector that is checked against Membership; it is never proof of authorization. The
API includes auth routes, `GET /api/companies`, `GET /api/companies/consolidated`, and
`GET /api/companies/:companyId/clients`.

Use service methods from every future route rather than querying Prisma directly.
Request bodies must not carry trusted `companyId`, role, membership, survey revision,
or question ownership. The response service derives survey/revision from an active
cycle/integration join, loads questions under that tenant/revision, validates them,
and inserts the response and answers in one transaction.

## Remaining production controls

- The login/logout handlers set `HttpOnly`, production `Secure`, `SameSite=Lax`,
  `Path=/`, bounded `Max-Age`, and validate request origin. Add CSRF tests, session
  revocation/rotation, and audit logging without credentials or response payloads.
- The current login limiter is process-local. Replace it with shared storage (such as
  Redis or an edge/WAF limiter) before horizontal production deployment.
- Implement PostgreSQL RLS in reviewed SQL migrations later. Keep per-request tenant
  context transaction-local and use an application DB role without `BYPASSRLS`.
- `UserProvisioningService` hashes passwords before persistence and requires an
  authorized company context. Add an audited operator/admin UI and secure invite or
  first-account bootstrap flow. Confirm the company slugs used by consolidated access.
- Add write routes for remaining resources only after schemas and authorization policy
  are reviewed. Google Forms ingestion is intentionally not implemented here.
- Add PostgreSQL integration tests for FK/RLS enforcement, transaction-local tenant
  context with pooled connections, and concurrent unique-key response ingestion.
