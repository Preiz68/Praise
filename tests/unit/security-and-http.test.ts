import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { sanitizeRedirectPath } from "@/lib/security/redirect";
import { chunkArray, isValidFirestoreDocId } from "@/lib/firebase/firestore-helpers";
import { buildSessionCookieOptions, normalizeFirebasePrivateKey } from "@/lib/firebase/admin";
import { Errors } from "@/lib/http/errors";
import { errorToNextResponse, verifySameOriginRequest } from "@/lib/http/handler";
import { proxy } from "@/proxy";

describe("Security & HTTP Layer Contracts", () => {
  describe("sanitizeRedirectPath", () => {
    it("allows clean relative application paths", () => {
      expect(sanitizeRedirectPath("/dashboard", "/fallback")).toBe("/dashboard");
      expect(sanitizeRedirectPath("/topics/abc-123/assess?retake=1", "/dashboard")).toBe(
        "/topics/abc-123/assess?retake=1"
      );
    });

    it("blocks protocol-relative, backslash, and external open-redirect vectors", () => {
      expect(sanitizeRedirectPath("//evil.example.com", "/dashboard")).toBe("/dashboard");
      expect(sanitizeRedirectPath("/\\evil.example.com", "/dashboard")).toBe("/dashboard");
      expect(sanitizeRedirectPath("https://evil.example.com", "/dashboard")).toBe("/dashboard");
      expect(sanitizeRedirectPath("javascript:alert(1)", "/dashboard")).toBe("/dashboard");
      expect(sanitizeRedirectPath("/dashboard\r\nSet-Cookie: bad=1", "/dashboard")).toBe(
        "/dashboard"
      );
      expect(sanitizeRedirectPath(null, "/admin")).toBe("/admin");
    });
  });

  describe("Firestore helpers", () => {
    it("validates Firestore document IDs strictly", () => {
      expect(isValidFirestoreDocId("topic_123")).toBe(true);
      expect(isValidFirestoreDocId("")).toBe(false);
      expect(isValidFirestoreDocId("a/b")).toBe(false);
      expect(isValidFirestoreDocId("..")).toBe(false);
      expect(isValidFirestoreDocId(null)).toBe(false);
      expect(isValidFirestoreDocId(undefined)).toBe(false);
    });

    it("chunks arrays cleanly and rejects non-positive chunk sizes", () => {
      expect(chunkArray([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
      expect(() => chunkArray([1], 0)).toThrow();
    });
  });

  describe("errorToNextResponse", () => {
    it("serializes DomainError with exact status, code, and correlation ID", async () => {
      const err = Errors.topicLocked();
      const res = errorToNextResponse(err, "req-test-123", "POST /api/assessments/start");

      expect(res.status).toBe(403);
      expect(res.headers.get("x-request-id")).toBe("req-test-123");
      const json = await res.json();
      expect(json.code).toBe("TOPIC_LOCKED");
      expect(json.requestId).toBe("req-test-123");
    });

    it("redacts unexpected internal errors from client responses", async () => {
      const internalErr = new Error("FIREBASE_PRIVATE_KEY parse error on line 42");
      const res = errorToNextResponse(internalErr, "req-500", "POST /api/auth/session");

      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.code).toBe("INTERNAL_ERROR");
      expect(JSON.stringify(json)).not.toContain("FIREBASE_PRIVATE_KEY");
    });
  });

  describe("CSRF same-origin & Proxy protections", () => {
    it("allows same-origin and non-mutating requests", () => {
      const getReq = new NextRequest("https://masterygate.app/api/profile", {
        method: "GET",
        headers: { origin: "https://evil.example.com" },
      });
      expect(() => verifySameOriginRequest(getReq)).not.toThrow();

      const sameOriginPost = new NextRequest("https://masterygate.app/api/auth/session", {
        method: "POST",
        headers: {
          host: "masterygate.app",
          origin: "https://masterygate.app",
          "sec-fetch-site": "same-origin",
        },
      });
      expect(() => verifySameOriginRequest(sameOriginPost)).not.toThrow();
    });

    it("rejects cross-origin POST/PATCH/DELETE mutations at handler and proxy boundary", async () => {
      const crossOriginPost = new NextRequest("https://masterygate.app/api/auth/logout", {
        method: "POST",
        headers: {
          host: "masterygate.app",
          origin: "https://attacker.example.com",
        },
      });
      expect(() => verifySameOriginRequest(crossOriginPost)).toThrow();

      const proxyRes = await proxy(crossOriginPost);
      expect(proxyRes.status).toBe(403);

      const crossSiteFetchMeta = new NextRequest("https://masterygate.app/api/profile", {
        method: "PATCH",
        headers: {
          host: "masterygate.app",
          "sec-fetch-site": "cross-site",
        },
      });
      expect(() => verifySameOriginRequest(crossSiteFetchMeta)).toThrow();
    });

    it("preserves full path and query string cleanly when proxy redirects unauthenticated users", async () => {
      const req = new NextRequest("https://masterygate.app/arena?tab=challenges&opponent=abc_1");
      const res = await proxy(req);
      expect(res.status).toBe(307);
      const location = new URL(res.headers.get("location")!);
      expect(location.pathname).toBe("/login");
      expect(location.searchParams.get("next")).toBe("/arena?tab=challenges&opponent=abc_1");
      expect(location.searchParams.get("tab")).toBeNull();
    });
  });

  describe("Firebase Admin key & cookie normalization", () => {
    it("normalizes quoted and escaped PEM private keys cleanly", () => {
      const raw = '"-----BEGIN PRIVATE KEY-----\\r\\nLINE1\\nLINE2\\r\\n-----END PRIVATE KEY-----"';
      const normalized = normalizeFirebasePrivateKey(raw);
      expect(normalized).toBe(
        "-----BEGIN PRIVATE KEY-----\nLINE1\nLINE2\n-----END PRIVATE KEY-----"
      );

      // Single-line space-collapsed PEM key (common Vercel copy-paste issue)
      const singleLine =
        "-----BEGIN PRIVATE KEY----- MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj -----END PRIVATE KEY-----";
      const reflowed = normalizeFirebasePrivateKey(singleLine);
      expect(reflowed).toContain("-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj\n-----END PRIVATE KEY-----");

      // Double-escaped \\n PEM key
      const doubleEscaped = '"-----BEGIN PRIVATE KEY-----\\\\nLINE1\\\\n-----END PRIVATE KEY-----"';
      expect(normalizeFirebasePrivateKey(doubleEscaped)).toBe(
        "-----BEGIN PRIVATE KEY-----\nLINE1\n-----END PRIVATE KEY-----"
      );

      // Whole serviceAccount JSON pasted accidentally
      const wholeJson = JSON.stringify({
        type: "service_account",
        private_key: "-----BEGIN PRIVATE KEY-----\nABC123\n-----END PRIVATE KEY-----\n",
      });
      expect(normalizeFirebasePrivateKey(wholeJson)).toBe(
        "-----BEGIN PRIVATE KEY-----\nABC123\n-----END PRIVATE KEY-----"
      );
    });

    it("builds strict HttpOnly Lax session cookie options", () => {
      const opts = buildSessionCookieOptions(3600);
      expect(opts.httpOnly).toBe(true);
      expect(opts.sameSite).toBe("lax");
      expect(opts.path).toBe("/");
      expect(opts.maxAge).toBe(3600);
    });
  });
});
