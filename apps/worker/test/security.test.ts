/* eslint-disable @typescript-eslint/no-deprecated -- SELF remains the typed fetch binding in this test configuration. */
import { createExecutionContext, SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import worker from "../src/index";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { errorResponse } from "../src/lib/errors";
import { uploadRoutes } from "../src/routes/uploads";
import { downloadChatExport } from "../src/routes/webhooks";
import type { AppBindings } from "../src/types";

describe("API security boundaries", () => {
  it("rejects untrusted domains and non-HTTPS protocols in chat download URLs (SSRF prevention)", async () => {
    await expect(
      downloadChatExport("http://169.254.169.254/latest/meta-data", 1000),
    ).rejects.toThrow("Chat download URL must use HTTPS.");

    await expect(
      downloadChatExport("https://malicious-domain.com/chat.json", 1000),
    ).rejects.toThrow("Chat download URL domain is not allowed.");

    await expect(
      downloadChatExport("https://attacker.cloudflare.com.evil.com/chat.json", 1000),
    ).rejects.toThrow("Chat download URL domain is not allowed.");
  });

  it("sets redirect option to error when executing chat download fetch (SSRF redirect prevention)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ test: "data" }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Content-Length": "15" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await downloadChatExport("https://cloudflare.com/chat.json", 1000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.redirect).toBe("error");

    vi.unstubAllGlobals();
  });
  it("rejects an unapproved browser origin", async () => {
    const response = await SELF.fetch("https://api.example.test/api/health", {
      headers: { Origin: "https://attacker.example" },
    });
    expect(response.status).toBe(403);
    const body = await response.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("ORIGIN_NOT_ALLOWED");
  });

  it.each([
    ["/api/readers/private-id", "/api/readers/:id"],
    ["/api/readers/online", "/api/readers/online"],
  ])("logs the endpoint template when CORS rejects %s before routing", async (path, template) => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const completionLog = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const response = await worker.fetch(
        new Request(`https://api.example.test${path}?invite=private-token`, {
          headers: { Origin: "https://attacker.example" },
        }),
        env as unknown as Env, // CORS returns before any provider credentials are needed.
        createExecutionContext(),
      );
      expect(response.status).toBe(403);
      for (const [log, message] of [[errorLog, "Request failed"], [completionLog, "Request completed"]] as const) {
        const entry = log.mock.calls.flat().find((line) => typeof line === "string" && line.includes(message));
        expect(entry).toContain(`"route":"${template}"`);
        expect(entry).not.toContain("private-id");
        expect(entry).not.toContain("private-token");
      }
    } finally {
      errorLog.mockRestore();
      completionLog.mockRestore();
    }
  });

  it("echoes an approved browser origin in CORS responses", async () => {
    const origin = "http://127.0.0.1:5173";
    const response = await SELF.fetch("https://api.example.test/api/health", {
      headers: { Origin: origin },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
  });

  it("answers preflight requests for an approved browser origin", async () => {
    const origin = "http://127.0.0.1:5173";
    const response = await SELF.fetch("https://api.example.test/api/forum/posts", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "GET",
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(response.headers.get("Vary")).toBe("Origin");
  });

  it("allows the signed Reader image headers in upload preflights", async () => {
    const response = await SELF.fetch(
      "https://api.example.test/api/uploads/reader-image",
      {
        method: "OPTIONS",
        headers: {
          Origin: "http://127.0.0.1:5173",
          "Access-Control-Request-Method": "PUT",
          "Access-Control-Request-Headers":
            "authorization,content-type,x-soulseer-upload-capability,x-soulseer-upload-signature",
        },
      },
    );
    expect(response.status).toBe(204);
    const allowed = response.headers
      .get("Access-Control-Allow-Headers")
      ?.toLowerCase();
    expect(allowed).toContain("x-soulseer-upload-capability");
    expect(allowed).toContain("x-soulseer-upload-signature");
  });

  it("requires authentication for Admin operations", async () => {
    const response = await SELF.fetch("https://api.example.test/api/admin/users");
    expect(response.status).toBe(401);
    const body = await response.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("AUTH_REQUIRED");
  });

  it("rejects unsigned payment webhooks", async () => {
    const response = await SELF.fetch("https://api.example.test/api/webhooks/stripe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(400);
    const body = await response.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("MISSING_SIGNATURE");
  });

  it("sets defensive response headers", async () => {
    const response = await SELF.fetch("https://api.example.test/api/health");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
  });

  it("rejects invalid UUID parameters with 400 Bad Request", async () => {
    const response = await SELF.fetch("https://api.example.test/api/readers/invalid-uuid-format");
    expect(response.status).toBe(400);
    const body = await response.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe("INVALID_UUID");
    expect(body.error.message).toContain("must be a valid UUID");
  });

  it("rejects invalid readerId query parameter for admin upload capability request", async () => {
    const testApp = new Hono<AppBindings>();
    testApp.post("/test-capability", async (c) => {
      c.set("user", {
        id: "11111111-1111-1111-1111-111111111111",
        role: "admin",
        status: "active",
        email: "admin@example.com",
        username: "admin",
        fullName: "Admin",
        neonAuthUserId: "auth-1",
      });
      const handlers = uploadRoutes.routes.filter(
        (r) => r.path === "/reader-image/capability" && r.method === "POST",
      );
      const uploadHandler = handlers[handlers.length - 1]?.handler;
      if (!uploadHandler) throw new Error("Handler not found");
      return uploadHandler(c, async () => {});
    });
    testApp.onError((err, c) => errorResponse(err, c));

    const res = await testApp.request(
      "/test-capability?readerId=not-a-valid-uuid",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: "avatar.jpg",
          contentType: "image/jpeg",
          size: 2048,
        }),
      },
      {
        DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/test",
        UPLOAD_SIGNING_SECRET: "secret",
      },
    );

    expect(res.status).toBe(400);
    const body = await res.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe("INVALID_UUID");
    expect(body.error.message).toContain("readerId");
  });
});
