/** A context change remounts tenant-scoped client views so no previous-company state survives. */
export function tenantViewKey(companyId?: string): string {
  return companyId ? `company:${companyId}` : "company:unselected";
}
