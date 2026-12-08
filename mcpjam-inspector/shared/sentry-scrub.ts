/**
 * Redacts credentials from Sentry events before they leave the process.
 *
 * Browser history instrumentation records full URLs as navigation
 * breadcrumbs (`data.from` / `data.to`), so a token that ever sat in the
 * query string or hash would otherwise ship to Sentry with every event.
 */

const SENSITIVE_PARAMS = [
  "token",
  "_token",
  "auth_token",
  "access_token",
  "id_token",
  "refresh_token",
  "code",
];

const SENSITIVE_PARAM_RE = new RegExp(
  `((?:^|[?&#])(?:${SENSITIVE_PARAMS.join("|")})=)[^&#\\s"']*`,
  "gi",
);

const BEARER_RE = /(\bBearer\s+)[A-Za-z0-9._~+/=-]+/gi;

export function scrubSensitiveText(value: string): string {
  return value
    .replace(SENSITIVE_PARAM_RE, "$1[REDACTED]")
    .replace(BEARER_RE, "$1[REDACTED]");
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrubSensitiveText(value);
  if (depth > 5 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = scrubValue(v, depth + 1);
  }
  return out;
}

type Loose = Record<string, unknown>;

function scrubBreadcrumbFields(breadcrumb: Loose): void {
  if (typeof breadcrumb.message === "string") {
    breadcrumb.message = scrubSensitiveText(breadcrumb.message);
  }
  if (breadcrumb.data) breadcrumb.data = scrubValue(breadcrumb.data);
}

export function scrubBreadcrumb<B>(breadcrumb: B): B {
  if (breadcrumb && typeof breadcrumb === "object") {
    scrubBreadcrumbFields(breadcrumb as Loose);
  }
  return breadcrumb;
}

export function scrubEvent<E>(event: E): E {
  if (!event || typeof event !== "object") return event;
  const e = event as Loose;

  const request = e.request as Loose | undefined;
  if (request) {
    for (const key of ["url", "query_string", "headers"] as const) {
      if (request[key] !== undefined) request[key] = scrubValue(request[key]);
    }
  }

  if (Array.isArray(e.breadcrumbs)) {
    for (const breadcrumb of e.breadcrumbs as Loose[]) {
      scrubBreadcrumbFields(breadcrumb);
    }
  }

  if (Array.isArray(e.spans)) {
    for (const span of e.spans as Loose[]) {
      if (typeof span.description === "string") {
        span.description = scrubSensitiveText(span.description);
      }
      if (span.data) span.data = scrubValue(span.data);
    }
  }

  return event;
}
