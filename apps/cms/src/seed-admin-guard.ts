/**
 * Returns 404 for every request to `/auth/seed-admin`, which this CMS must
 * never serve.
 *
 * `@sonicjs-cms/core@3.0.0-beta.26` mounts `POST /auth/seed-admin` with no
 * authentication: the handler sits in core's auth routes (better-auth's
 * `/auth` basePath) behind nothing but a 10-per-minute rate limit, and the
 * path is in core's `DEFAULT_EXEMPT_PATHS`, so no auth middleware covers it.
 * One unauthenticated request creates or resets two fixed accounts with
 * publicly known passwords:
 *
 *   `admin@sonicjs.com` / `sonicjs!` — role `admin`
 *   `e@e.com` / `123123123` — role `editor`
 *
 * "Resets" means it overwrites `auth_account.password` for the existing
 * user, and "creates" means it inserts with fixed ids (`admin-user-id`,
 * `editor-user-eddie`) and grants the rbac roles. With emailAndPassword
 * sign-in enabled, that is an instant, complete CMS takeover for anyone
 * who can reach the Worker: the admin session can write any collection,
 * mint API keys, and change rbac grants.
 *
 * Nothing here needs that route. Deploy-time seeding goes through
 * `apps/cms/scripts/seed-admin.ts`, which writes D1 directly and never
 * touches the HTTP route. The fix is to make the route not exist.
 *
 * Every method is refused, not just the live POST. The hole today is POST,
 * but core has already shifted what mounts ahead of what under us once (see
 * global-variables-guard.ts), the cost of a wrong method carve-out is a
 * known-password admin, and the cost of refusing everything is nothing: no
 * legitimate client of this CMS ever calls the path. A 404 rather than a
 * 403 because the route is meant to be indistinguishable from absent — a
 * prober learns only that nothing is there.
 *
 * This runs in the fetch wrapper, ahead of the whole app, where it lands
 * before core's route table. A plugin cannot do it: core registers its auth
 * routes before any user plugin, and Hono answers with the first handler
 * that matches. Same position and reasoning as global-variables-guard.ts.
 */

const GUARDED_PATH = '/auth/seed-admin';

// Whole-segment matching, same rule as global-variables-guard.ts: this path
// and anything under it, but never `/auth/seed-admin-export` by accident.
function isSeedAdminPath(pathname: string): boolean {
  return pathname === GUARDED_PATH || pathname.startsWith(`${GUARDED_PATH}/`);
}

/**
 * The 404 to send instead of dispatching, or null to let the app handle it.
 */
export function guardSeedAdmin(request: Request): Response | null {
  const { pathname } = new URL(request.url);
  if (!isSeedAdminPath(pathname)) return null;

  // Deliberately empty-bodied: identical semantics to "no such route",
  // which is exactly what this CMS wants the path to report.
  return new Response(null, { status: 404 });
}
