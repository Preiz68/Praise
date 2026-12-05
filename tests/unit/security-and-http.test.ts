import { describe, expect, it } from "vitest";
import { sanitizeRedirectPath } from "@/lib/security/redirect";
import { chunkArray, isValidFirestoreDocId } from "@/lib/firebase/firestore-helpers";
import { Errors } from "@/lib/http/errors";
import { errorToNextResponse } from "@/lib/http/handler";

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
});
