/**
 * Which rows a caller may touch. `{ all: true }` = main admin in /master. `{ ownerId }` = one owner's
 * rows (`null` = the main admin's own rows, e.g. the main admin's kiosk).
 */
export type DataScope = { all: true } | { ownerId: string | null };

/** Adds the `owner_id` filter for a scoped caller to a Supabase query. */
export function withScope<Q>(query: Q, scope: DataScope): Q {
  if ("all" in scope) return query;
  const filter = query as unknown as { eq(column: string, value: string): Q; is(column: string, value: null): Q };
  return scope.ownerId ? filter.eq("owner_id", scope.ownerId) : filter.is("owner_id", null);
}

/** Owner to store on a new row created by this caller (main admin creates rows that are their own). */
export const ownerForNewRow = (scope: DataScope) => ("all" in scope ? null : scope.ownerId);

/** May this caller touch a row owned by `ownerId`? */
export const canTouch = (scope: DataScope, ownerId: string | null) =>
  "all" in scope || scope.ownerId === ownerId;
