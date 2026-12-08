import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

const validateJwt = vi.fn();
vi.mock("../jwt.js", () => ({
  validateJwt: (token: string) => validateJwt(token),
}));

const { isSpaIndexPath, pageJwtScript, resolvePageJwt } =
  await import("../page-jwt.js");

function appResolving() {
  const app = new Hono();
  app.get("/", async (c) => c.json({ jwt: (await resolvePageJwt(c)) ?? null }));
  return app;
}

async function resolveWithCookie(cookie?: string) {
  const res = await appResolving().request("/", {
    headers: cookie ? { Cookie: cookie } : {},
  });
  return ((await res.json()) as { jwt: string | null }).jwt;
}

describe("resolvePageJwt", () => {
  beforeEach(() => {
    validateJwt.mockReset();
  });

  it("uses the portal session cookie when it verifies", async () => {
    validateJwt.mockResolvedValue({ valid: true, claims: {} });
    expect(await resolveWithCookie("access_token=portal.jwt.sig")).toBe(
      "portal.jwt.sig",
    );
    expect(validateJwt).toHaveBeenCalledWith("portal.jwt.sig");
  });

  it("prefers the portal session over an older landing cookie", async () => {
    validateJwt.mockResolvedValue({ valid: true, claims: {} });
    expect(
      await resolveWithCookie(
        "auth_token=old.jwt.sig; access_token=new.jwt.sig",
      ),
    ).toBe("new.jwt.sig");
  });

  it("ignores a portal cookie that fails verification", async () => {
    validateJwt.mockResolvedValue({ valid: false, error: "bad signature" });
    expect(await resolveWithCookie("access_token=forged.jwt.sig")).toBeNull();
    expect(
      await resolveWithCookie(
        "access_token=forged.jwt.sig; auth_token=landing.jwt.sig",
      ),
    ).toBe("landing.jwt.sig");
  });

  it("falls back to the landing cookie without verifying again", async () => {
    expect(await resolveWithCookie("auth_token=landing.jwt.sig")).toBe(
      "landing.jwt.sig",
    );
    expect(validateJwt).not.toHaveBeenCalled();
  });

  it("returns undefined without either cookie", async () => {
    expect(await resolveWithCookie()).toBeNull();
  });
});

describe("isSpaIndexPath", () => {
  it("routes the document root to the injecting HTML handler", () => {
    expect(isSpaIndexPath("/")).toBe(true);
    expect(isSpaIndexPath("/index.html")).toBe(true);
  });

  it("leaves static files and deep links alone", () => {
    expect(isSpaIndexPath("/favicon.ico")).toBe(false);
    expect(isSpaIndexPath("/servers")).toBe(false);
    expect(isSpaIndexPath("/assets/index.html")).toBe(false);
  });
});

describe("pageJwtScript", () => {
  it("escapes characters that could close the script tag", () => {
    const script = pageJwtScript("a</script><script>alert(1)</script>");
    expect(script).not.toContain("</script><script>");
    expect(script).toBe(
      '<script>window.__JWT_FROM_COOKIE__="a\\u003c/script>\\u003cscript>alert(1)\\u003c/script>";</script>',
    );
  });
});
