/**
 * Resolve the Fletch JWT that the HTML document hands to the client on load.
 */

import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { validateJwt } from "./jwt.js";

/** Set by /auth/landing after it verifies a portal handoff token. */
export const LANDING_AUTH_COOKIE = "auth_token";

/**
 * The partner portal's HttpOnly session cookie. The backend scopes it to the
 * shared parent domain (.fletch.co), so the browser also sends it here.
 */
export const PORTAL_SESSION_COOKIE = "access_token";

/**
 * Prefer the portal session so a fresh portal login replaces an older
 * landing cookie. The portal cookie is written by another app, so it is only
 * used once it verifies against the configured issuer keys.
 */
export async function resolvePageJwt(c: Context): Promise<string | undefined> {
  const portalToken = getCookie(c, PORTAL_SESSION_COOKIE);
  if (portalToken && (await validateJwt(portalToken)).valid) {
    return portalToken;
  }
  return getCookie(c, LANDING_AUTH_COOKIE) || undefined;
}

/** Paths that must reach the HTML handler that injects the page scripts. */
export function isSpaIndexPath(path: string): boolean {
  return path === "/" || path === "/index.html";
}

/**
 * Inline script that exposes the JWT as `window.__JWT_FROM_COOKIE__`.
 * `<` is escaped so a tampered cookie value cannot close the script tag.
 */
export function pageJwtScript(token: string): string {
  const literal = JSON.stringify(token).replace(/</g, "\\u003c");
  return `<script>window.__JWT_FROM_COOKIE__=${literal};</script>`;
}
