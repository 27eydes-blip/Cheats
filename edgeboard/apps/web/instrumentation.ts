/**
 * Optional server-side error reporting via Sentry (only when SENTRY_DSN is set).
 * No PII: sendDefaultPii is off and request bodies/headers are not attached.
 */
type Capture = (e: unknown, extra?: Record<string, unknown>) => void;
let capture: Capture | null = null;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/node");
  Sentry.init({ dsn: process.env.SENTRY_DSN, sendDefaultPii: false, tracesSampleRate: 0 });
  capture = (e, extra) => Sentry.captureException(e, { extra });
}

export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routePath?: string; routeType?: string }) {
  console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", svc: "web", msg: "request error", route: context.routePath, type: context.routeType, method: request.method, error: err instanceof Error ? err.message : String(err) }));
  capture?.(err, { route: context.routePath, method: request.method });
}
