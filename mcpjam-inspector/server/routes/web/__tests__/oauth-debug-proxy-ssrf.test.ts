/**
 * End-to-end SSRF checks for POST /api/web/oauth/debug/proxy (pentest G-1/G-2).
 * Unlike oauth.test.ts, the real proxy and SSRF guard run here; only DNS is
 * stubbed, so no request leaves the test process.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("node:dns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns")>();
  const rebound: Record<string, string> = {
    "metadata.attacker.test": "169.254.169.254",
    "lan.attacker.test": "10.0.0.5",
    "v6-metadata.attacker.test": "fd00:ec2::254",
  };
  const lookup = (hostname: string, options: unknown, callback: unknown) => {
    const cb = (typeof options === "function" ? options : callback) as (
      err: NodeJS.ErrnoException | null,
      addresses: { address: string; family: number }[],
    ) => void;
    const address = rebound[hostname];
    if (!address) {
      const err = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
      err.code = "ENOTFOUND";
      return cb(err, []);
    }
    cb(null, [{ address, family: address.includes(":") ? 6 : 4 }]);
  };
  return { ...actual, lookup, default: { ...actual, lookup } };
});

import {
  createWebTestApp,
  expectJson,
  postJson,
} from "./helpers/test-app.js";
import { initGuestTokenSecret } from "../../../services/guest-token.js";

initGuestTokenSecret();

const DEBUG_PROXY = "/api/web/oauth/debug/proxy";

describe("web oauth debug proxy — SSRF guard", () => {
  const { app, token } = createWebTestApp();

  it("requires authentication", async () => {
    const response = await postJson(app, DEBUG_PROXY, {
      url: "https://example.com/.well-known/oauth-authorization-server",
    });
    expect(response.status).toBe(401);
  });

  it.each([
    ["AWS metadata (the pentest G-2 request)", "https://169.254.169.254/latest/meta-data/"],
    ["decimal-encoded metadata IP", "https://2852039166/latest/meta-data/"],
    ["hex-encoded metadata IP", "https://0xa9fea9fe/latest/meta-data/"],
    ["IPv4-mapped IPv6 metadata IP", "https://[::ffff:a9fe:a9fe]/"],
    ["AWS IPv6 metadata endpoint", "https://[fd00:ec2::254]/latest/meta-data/"],
    ["loopback", "https://127.0.0.1:6274/api/web/oauth/proxy"],
    ["localhost name", "https://localhost/"],
    ["RFC 1918", "https://10.0.0.1/"],
    ["unspecified address", "https://0.0.0.0/"],
  ])("blocks %s", async (_label, url) => {
    const response = await postJson(app, DEBUG_PROXY, { url }, token);
    const { status, data } = await expectJson<{ code: string; message: string }>(
      response,
    );
    expect(status).toBe(400);
    expect(data.message).toMatch(/private|reserved/i);
  });

  it.each([
    ["metadata.attacker.test", "169.254.169.254"],
    ["lan.attacker.test", "10.0.0.5"],
    ["v6-metadata.attacker.test", "fd00:ec2::254"],
  ])(
    "blocks a public-looking hostname that resolves to a private IP (%s)",
    async (host, address) => {
      const response = await postJson(
        app,
        DEBUG_PROXY,
        { url: `https://${host}/latest/meta-data/` },
        token,
      );
      const { status, data } = await expectJson<{ message: string }>(response);
      expect(status).toBe(400);
      expect(data.message).toContain(address);
    },
  );

  it("rejects plain HTTP targets", async () => {
    const response = await postJson(
      app,
      DEBUG_PROXY,
      { url: "http://example.com/" },
      token,
    );
    const { status, data } = await expectJson<{ message: string }>(response);
    expect(status).toBe(400);
    expect(data.message).toMatch(/HTTPS/);
  });

  it("rejects credentials embedded in the URL", async () => {
    const response = await postJson(
      app,
      DEBUG_PROXY,
      { url: "https://user:pass@example.com/" },
      token,
    );
    expect(response.status).toBe(400);
  });
});
