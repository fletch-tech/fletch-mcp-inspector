import { describe, expect, it } from "vitest";
import {
  scrubBreadcrumb,
  scrubEvent,
  scrubSensitiveText,
} from "../sentry-scrub";

const JWT_B64 = "ZXlKcmFXUWlPaUl4TWpNMElpd2lZV3huSWpvaVVsTXlOVFlpZlE";

describe("scrubSensitiveText", () => {
  it("redacts token-like query and hash params", () => {
    expect(scrubSensitiveText(`/?token=${JWT_B64}`)).toBe(
      "/?token=[REDACTED]",
    );
    expect(scrubSensitiveText(`/#/servers?a=1&access_token=abc&b=2`)).toBe(
      "/#/servers?a=1&access_token=[REDACTED]&b=2",
    );
    expect(scrubSensitiveText("/sse?_token=s3cret")).toBe(
      "/sse?_token=[REDACTED]",
    );
    expect(scrubSensitiveText("/oauth/callback?code=xyz&state=s")).toBe(
      "/oauth/callback?code=[REDACTED]&state=s",
    );
    expect(scrubSensitiveText("token=abc&page=2")).toBe(
      "token=[REDACTED]&page=2",
    );
  });

  it("redacts bearer credentials", () => {
    expect(scrubSensitiveText("Authorization: Bearer eyJ.a.b")).toBe(
      "Authorization: Bearer [REDACTED]",
    );
  });

  it("leaves unrelated params alone", () => {
    expect(scrubSensitiveText("/?tokens=1&mytoken=2&page=3")).toBe(
      "/?tokens=1&mytoken=2&page=3",
    );
  });
});

describe("scrubBreadcrumb", () => {
  it("redacts the navigation breadcrumb reported in the pentest (F-2)", () => {
    const breadcrumb = scrubBreadcrumb({
      category: "navigation",
      data: { from: `/?token=${JWT_B64}`, to: "/" },
    });
    expect(breadcrumb.data).toEqual({ from: "/?token=[REDACTED]", to: "/" });
  });

  it("redacts fetch URLs and messages", () => {
    const breadcrumb = scrubBreadcrumb({
      category: "fetch",
      message: "GET /api/x?token=abc",
      data: { url: "https://h/api/x?token=abc", status_code: 200 },
    });
    expect(breadcrumb.message).toBe("GET /api/x?token=[REDACTED]");
    expect(breadcrumb.data).toEqual({
      url: "https://h/api/x?token=[REDACTED]",
      status_code: 200,
    });
  });
});

describe("scrubEvent", () => {
  it("redacts request, breadcrumbs and spans", () => {
    const event = scrubEvent({
      request: {
        url: `https://inspector/?token=${JWT_B64}`,
        query_string: `token=${JWT_B64}`,
        headers: { Referer: `https://studio/?token=${JWT_B64}` },
      },
      breadcrumbs: [{ data: { from: `/?token=${JWT_B64}`, to: "/" } }],
      spans: [
        {
          description: "GET https://h/?access_token=abc",
          data: { "http.url": "https://h/?access_token=abc" },
        },
      ],
    });

    const serialized = JSON.stringify(event);
    expect(serialized).not.toContain(JWT_B64);
    expect(serialized).not.toContain("access_token=abc");
    expect(event.request.url).toBe("https://inspector/?token=[REDACTED]");
    expect(event.breadcrumbs[0].data).toEqual({
      from: "/?token=[REDACTED]",
      to: "/",
    });
  });

  it("passes events without sensitive data through unchanged", () => {
    const event = { message: "boom", request: { url: "https://h/a?b=1" } };
    expect(scrubEvent(event)).toEqual({
      message: "boom",
      request: { url: "https://h/a?b=1" },
    });
  });
});
