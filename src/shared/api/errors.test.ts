import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Schema from "effect/Schema";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  getNextCursorParam,
  InternalServerError,
  isInvalidCursorError,
  NotFoundError,
  normalizeClientFailure,
  normalizeHttpResponseError,
  normalizeStatusError,
  PayloadTooLargeError,
  parseStorageUploadError,
  RateLimitedError,
  SchemaDecodeError,
  ServiceUnavailableError,
  StorageUploadError,
  UnauthorizedError,
  UnknownError,
  UnsupportedMediaTypeError,
  UploadAbortedError,
  ValidationError,
} from "#shared/api/errors";
import { HonoOpenApiClientError } from "#shared/api/generated/client";

describe("shared/api/errors", () => {
  describe("status-specific Schema.TaggedError taxonomy and ErrorReporter annotations", () => {
    it("maps all 11 HTTP status codes with Hono error envelopes and marks 4xx ignored vs 5xx Error severity", () => {
      const cases = [
        [400, BadRequestError, "BadRequestError", true],
        [401, UnauthorizedError, "UnauthorizedError", true],
        [403, ForbiddenError, "ForbiddenError", true],
        [404, NotFoundError, "NotFoundError", true],
        [409, ConflictError, "ConflictError", true],
        [413, PayloadTooLargeError, "PayloadTooLargeError", true],
        [415, UnsupportedMediaTypeError, "UnsupportedMediaTypeError", true],
        [422, ValidationError, "ValidationError", true],
        [429, RateLimitedError, "RateLimitedError", true],
        [500, InternalServerError, "InternalServerError", false],
        [503, ServiceUnavailableError, "ServiceUnavailableError", false],
      ] as const;

      for (const [status, ErrorClass, tag, ignored] of cases) {
        const err = normalizeStatusError({
          status,
          body: {
            error: {
              code: `CODE_${status}`,
              message: `Message for ${status}`,
              requestId: `req-body-${status}`,
            },
          },
        });

        expect(err).toBeInstanceOf(ErrorClass);
        expect(err._tag).toBe(tag);
        expect(err.status).toBe(status);
        expect(err.code).toBe(`CODE_${status}`);
        expect(err.message).toBe(`Message for ${status}`);
        expect(err.requestId).toBe(`req-body-${status}`);
        expect(ErrorReporter.isIgnored(err)).toBe(ignored);

        if (!ignored) {
          expect(ErrorReporter.getSeverity(err)).toBe("Error");
          expect(err[ErrorReporter.attributes]).toMatchObject({
            status,
            code: `CODE_${status}`,
            requestId: `req-body-${status}`,
          });
        }
      }
    });

    it("round-trips Schema.TaggedError instances through Schema encode/decode for SSR hydration", () => {
      const original = new ValidationError({
        status: 422,
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        requestId: "req-422",
        issues: [{ code: "too_small", path: ["name"], message: "Required" }],
      });

      const encoded = Schema.encodeUnknownSync(ValidationError)(original);
      const decoded = Schema.decodeUnknownSync(ValidationError)(encoded);

      expect(decoded).toBeInstanceOf(ValidationError);
      expect(decoded.issues).toEqual([{ code: "too_small", path: ["name"], message: "Required" }]);
      expect(ErrorReporter.isIgnored(decoded)).toBe(true);

      const mediaErr = new UnsupportedMediaTypeError({
        status: 415,
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Unsupported media type",
        requestId: "req-415",
      });
      const decodedMedia = Schema.decodeUnknownSync(UnsupportedMediaTypeError)(
        Schema.encodeUnknownSync(UnsupportedMediaTypeError)(mediaErr),
      );
      expect(decodedMedia).toBeInstanceOf(UnsupportedMediaTypeError);
      expect(ErrorReporter.isIgnored(decodedMedia)).toBe(true);
    });
  });

  describe("multi-envelope decoding and requestId resolution priority", () => {
    it("decodes Better Auth flat { code?, message } error envelopes", () => {
      const err = normalizeStatusError({
        status: 401,
        body: {
          code: "INVALID_EMAIL_OR_PASSWORD",
          message: "Invalid email or password",
        },
        responseHeaders: { "x-request-id": "req-resp-1" },
        requestHeaders: { "x-request-id": "req-out-1" },
      });

      expect(err).toBeInstanceOf(UnauthorizedError);
      expect(err.code).toBe("INVALID_EMAIL_OR_PASSWORD");
      expect(err.message).toBe("Invalid email or password");
      expect(err.requestId).toBe("req-resp-1");
    });

    it("decodes GET /ready 503 payload and preserves full checks object on ServiceUnavailableError.data", () => {
      const readyPayload = {
        status: "unhealthy",
        timestamp: "2026-12-05T00:00:00.000Z",
        checks: {
          db: { status: "error", message: "connection refused" },
          redis: { status: "ok", latencyMs: 3 },
        },
      };

      const err = normalizeStatusError({
        status: 503,
        body: readyPayload,
        requestHeaders: { "x-request-id": "req-ready-1" },
      });

      expect(err).toBeInstanceOf(ServiceUnavailableError);
      if (err._tag === "ServiceUnavailableError") {
        expect(err.code).toBe("SERVICE_UNAVAILABLE");
        expect(err.requestId).toBe("req-ready-1");
        expect(err.data).toEqual(readyPayload);
      }
    });

    it("resolves requestId in strict priority: body.error.requestId -> response X-Request-Id -> outbound X-Request-Id -> unknown", () => {
      const fromBody = normalizeStatusError({
        status: 400,
        body: { error: { code: "BAD", message: "m", requestId: "from-body" } },
        responseHeaders: { "x-request-id": "from-response" },
        requestHeaders: { "x-request-id": "from-request" },
      });
      expect(fromBody.requestId).toBe("from-body");

      const fromResponse = normalizeStatusError({
        status: 400,
        body: { message: "flat error" },
        responseHeaders: { "x-request-id": "from-response" },
        requestHeaders: { "x-request-id": "from-request" },
      });
      expect(fromResponse.requestId).toBe("from-response");

      const fromRequest = normalizeStatusError({
        status: 400,
        body: { message: "flat error" },
        requestHeaders: { "x-request-id": "from-request" },
      });
      expect(fromRequest.requestId).toBe("from-request");

      const fallback = normalizeStatusError({
        status: 400,
        body: { message: "flat error" },
      });
      expect(fallback.requestId).toBe("unknown");
    });

    it("extracts 422 validation issues from details array", () => {
      const err = normalizeStatusError({
        status: 422,
        body: {
          error: {
            code: "VALIDATION_ERROR",
            message: "Validation failed",
            requestId: "req-val",
            details: [
              {
                code: "too_small",
                path: ["name"],
                message: "String must contain at least 1 character(s)",
              },
              { code: "invalid_type", path: ["items", 0], message: "Expected string" },
              "ignored-primitive",
            ],
          },
        },
      });

      expect(err).toBeInstanceOf(ValidationError);
      if (err._tag === "ValidationError") {
        expect(err.issues).toEqual([
          {
            code: "too_small",
            path: ["name"],
            message: "String must contain at least 1 character(s)",
          },
          { code: "invalid_type", path: ["items", 0], message: "Expected string" },
        ]);
      }
    });

    it("maps unknown status codes to UnknownError with Error severity", () => {
      const err = normalizeStatusError({
        status: 502,
        body: {
          error: {
            code: "BAD_GATEWAY",
            message: "Upstream service unreachable",
            requestId: "req-502",
          },
        },
      });

      expect(err).toBeInstanceOf(UnknownError);
      expect(err._tag).toBe("UnknownError");
      expect(err.status).toBe(502);
      expect(err.code).toBe("BAD_GATEWAY");
      expect(err.requestId).toBe("req-502");
      expect(ErrorReporter.getSeverity(err)).toBe("Error");
    });
  });

  describe("normalizeClientFailure and normalizeHttpResponseError", () => {
    it.effect("normalizes HonoOpenApiClientError using response status and payload", () =>
      Effect.gen(function* () {
        const request = HttpClientRequest.get("/api/v1/tasks").pipe(
          HttpClientRequest.setHeader("x-request-id", "req-outbound-openapigen"),
        );
        const response = HttpClientResponse.fromWeb(
          request,
          new Response(null, {
            status: 403,
            headers: { "x-request-id": "req-resp-403" },
          }),
        );
        const clientError = HonoOpenApiClientError(
          "ListTasks403",
          {
            error: {
              code: "FORBIDDEN",
              message: "Insufficient permissions",
              requestId: "req-body-403",
            },
          },
          response,
        );

        const normalized = yield* normalizeClientFailure(clientError, "/api/v1/tasks");
        expect(normalized).toBeInstanceOf(ForbiddenError);
        expect(normalized._tag).toBe("ForbiddenError");
        if (normalized._tag === "ForbiddenError") {
          expect(normalized.requestId).toBe("req-body-403");
          expect(normalized.code).toBe("FORBIDDEN");
        }
      }),
    );

    it.effect("normalizes HttpClientError StatusCodeError by reading the JSON body", () =>
      Effect.gen(function* () {
        const request = HttpClientRequest.get("/api/v1/tasks").pipe(
          HttpClientRequest.setHeader("x-request-id", "req-out-500"),
        );
        const response = HttpClientResponse.fromWeb(
          request,
          new Response(
            JSON.stringify({
              error: {
                code: "INTERNAL_SERVER_ERROR",
                message: "Database crashed",
                requestId: "req-srv-500",
              },
            }),
            { status: 500, headers: { "content-type": "application/json" } },
          ),
        );
        const statusErr = new HttpClientError.HttpClientError({
          reason: new HttpClientError.StatusCodeError({ request, response }),
        });

        const normalized = yield* normalizeClientFailure(statusErr, "/api/v1/tasks");
        expect(normalized).toBeInstanceOf(InternalServerError);
        if (normalized._tag === "InternalServerError") {
          expect(normalized.message).toBe("Database crashed");
          expect(normalized.requestId).toBe("req-srv-500");
        }
      }),
    );

    it.effect(
      "normalizes TransportError to UnknownError and SchemaError to SchemaDecodeError",
      () =>
        Effect.gen(function* () {
          const request = HttpClientRequest.get("/api/v1/tasks").pipe(
            HttpClientRequest.setHeader("x-request-id", "req-net-1"),
          );
          const transportErr = new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({
              request,
              cause: new TypeError("fetch failed"),
            }),
          });
          const normalizedNet = yield* normalizeClientFailure(transportErr, "/api/v1/tasks");
          expect(normalizedNet).toBeInstanceOf(UnknownError);
          if (normalizedNet._tag === "UnknownError") {
            expect(normalizedNet.requestId).toBe("req-net-1");
            expect(ErrorReporter.getSeverity(normalizedNet)).toBe("Error");
          }

          const schemaErr = yield* Schema.decodeUnknownEffect(Schema.Struct({ id: Schema.String }))(
            { id: 123 },
          ).pipe(Effect.flip);
          const normalizedDecode = yield* normalizeClientFailure(schemaErr, "/api/v1/tasks");
          expect(normalizedDecode).toBeInstanceOf(SchemaDecodeError);
          if (normalizedDecode._tag === "SchemaDecodeError") {
            expect(normalizedDecode.path).toBe("/api/v1/tasks");
            expect(ErrorReporter.getSeverity(normalizedDecode)).toBe("Error");
          }
        }),
    );

    it.effect(
      "normalizeHttpResponseError decodes non-2xx responses directly for AuthClient and SSE",
      () =>
        Effect.gen(function* () {
          const request = HttpClientRequest.post("/api/auth/sign-in/email").pipe(
            HttpClientRequest.setHeader("x-request-id", "req-auth-1"),
          );
          const response = HttpClientResponse.fromWeb(
            request,
            new Response(
              JSON.stringify({ code: "INVALID_CREDENTIALS", message: "Wrong password" }),
              {
                status: 401,
                headers: { "content-type": "application/json" },
              },
            ),
          );

          const normalized = yield* normalizeHttpResponseError(response);
          expect(normalized).toBeInstanceOf(UnauthorizedError);
          if (normalized._tag === "UnauthorizedError") {
            expect(normalized.code).toBe("INVALID_CREDENTIALS");
            expect(normalized.message).toBe("Wrong password");
            expect(normalized.requestId).toBe("req-auth-1");
          }
        }),
    );
  });

  describe("pagination helpers", () => {
    it("detects INVALID_CURSOR BadRequestError via isInvalidCursorError", () => {
      const invalidCursor = new BadRequestError({
        status: 400,
        code: "INVALID_CURSOR",
        message: "Cursor expired",
        requestId: "req-1",
      });
      const otherBadRequest = new BadRequestError({
        status: 400,
        code: "BAD_REQUEST",
        message: "Other",
        requestId: "req-2",
      });
      const forbidden = new ForbiddenError({
        status: 403,
        code: "INVALID_CURSOR",
        message: "Not 400",
        requestId: "req-3",
      });

      expect(isInvalidCursorError(invalidCursor)).toBe(true);
      expect(isInvalidCursorError(otherBadRequest)).toBe(false);
      expect(isInvalidCursorError(forbidden)).toBe(false);
      expect(isInvalidCursorError(null)).toBe(false);
    });

    it("returns next cursor only when hasMore is true and nextCursor is non-empty", () => {
      expect(getNextCursorParam({ meta: { hasMore: true, nextCursor: "abc123" } })).toBe("abc123");
      expect(
        getNextCursorParam({ meta: { hasMore: false, nextCursor: "abc123" } }),
      ).toBeUndefined();
      expect(getNextCursorParam({ meta: { hasMore: true, nextCursor: null } })).toBeUndefined();
      expect(getNextCursorParam({ meta: { hasMore: true, nextCursor: "" } })).toBeUndefined();
      expect(getNextCursorParam({})).toBeUndefined();
    });
  });

  describe("StorageUploadError and UploadAbortedError (ADR-0006, ADR-0009)", () => {
    it("defensively parses JSON and S3/R2 XML error bodies and applies dynamic ErrorReporter getters", () => {
      const xml403 = parseStorageUploadError({
        status: 403,
        responseText:
          '<?xml version="1.0" encoding="UTF-8"?><Error><Code>AccessDenied</Code><Message>Request has expired &amp; signature invalid</Message></Error>',
      });
      expect(xml403).toBeInstanceOf(StorageUploadError);
      expect(xml403.status).toBe(403);
      expect(xml403.code).toBe("AccessDenied");
      expect(xml403.message).toBe("Request has expired & signature invalid");
      expect(xml403.isNetworkError).toBe(false);
      expect(ErrorReporter.isIgnored(xml403)).toBe(true);
      expect(xml403[ErrorReporter.attributes]).toEqual({
        "http.status_code": 403,
        "storage.error_code": "AccessDenied",
        "storage.network_error": false,
      });
      expect(Object.keys(xml403[ErrorReporter.attributes])).not.toContain("uploadUrl");
      expect(Object.keys(xml403[ErrorReporter.attributes])).not.toContain("originalName");

      const json500 = parseStorageUploadError({
        status: 500,
        responseText: JSON.stringify({
          error: { code: "STORAGE_WRITE_FAILED", message: "Disk full" },
        }),
      });
      expect(json500.status).toBe(500);
      expect(json500.code).toBe("STORAGE_WRITE_FAILED");
      expect(json500.message).toBe("Disk full");
      expect(json500.isNetworkError).toBe(false);
      expect(ErrorReporter.isIgnored(json500)).toBe(false);
      expect(ErrorReporter.getSeverity(json500)).toBe("Error");
      expect(json500[ErrorReporter.attributes]).toEqual({
        "http.status_code": 500,
        "storage.error_code": "STORAGE_WRITE_FAILED",
        "storage.network_error": false,
      });

      const networkErr = parseStorageUploadError({
        status: null,
        isNetworkError: true,
        fallbackMessage: "Network connection interrupted during storage upload",
      });
      expect(networkErr.status).toBeNull();
      expect(networkErr.isNetworkError).toBe(true);
      expect(ErrorReporter.isIgnored(networkErr)).toBe(false);
      expect(ErrorReporter.getSeverity(networkErr)).toBe("Error");
      expect(networkErr[ErrorReporter.attributes]).toEqual({
        "http.status_code": null,
        "storage.error_code": "NETWORK_ERROR",
        "storage.network_error": true,
      });
    });

    it("round-trips StorageUploadError through Schema and marks UploadAbortedError as ignored non-Defect", () => {
      const original = new StorageUploadError({
        status: 413,
        code: "EntityTooLarge",
        message: "Upload exceeds maximum allowed size",
        isNetworkError: false,
      });
      const encoded = Schema.encodeUnknownSync(StorageUploadError)(original);
      const decoded = Schema.decodeUnknownSync(StorageUploadError)(encoded);
      expect(decoded).toBeInstanceOf(StorageUploadError);
      expect(ErrorReporter.isIgnored(decoded)).toBe(true);

      const aborted = new UploadAbortedError({ message: "Upload canceled" });
      expect(aborted._tag).toBe("UploadAbortedError");
      expect(ErrorReporter.isIgnored(aborted)).toBe(true);
    });
  });
});
