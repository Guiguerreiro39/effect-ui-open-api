import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as HttpClientError from "effect/http/HttpClientError";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Schema from "effect/Schema";
import type { HonoOpenApiClientError } from "./generated/client.ts";

export const ApiErrorDetailIssueSchema = Schema.Struct({
  code: Schema.optional(Schema.String),
  path: Schema.optional(Schema.Array(Schema.Union([Schema.String, Schema.Number]))),
  message: Schema.optional(Schema.String),
});
export type ApiErrorDetailIssue = typeof ApiErrorDetailIssueSchema.Type;

const baseApiErrorFields = {
  code: Schema.String,
  message: Schema.String,
  requestId: Schema.String,
  details: Schema.optional(Schema.Unknown),
};

export class BadRequestError extends Schema.TaggedError<BadRequestError>()("BadRequestError", {
  ...baseApiErrorFields,
  status: Schema.Literal(400),
}) {
  override readonly [ErrorReporter.ignore] = true;
}

export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()(
  "UnauthorizedError",
  {
    ...baseApiErrorFields,
    status: Schema.Literal(401),
  },
) {
  override readonly [ErrorReporter.ignore] = true;
}

export class ForbiddenError extends Schema.TaggedError<ForbiddenError>()("ForbiddenError", {
  ...baseApiErrorFields,
  status: Schema.Literal(403),
}) {
  override readonly [ErrorReporter.ignore] = true;
}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("NotFoundError", {
  ...baseApiErrorFields,
  status: Schema.Literal(404),
}) {
  override readonly [ErrorReporter.ignore] = true;
}

export class ConflictError extends Schema.TaggedError<ConflictError>()("ConflictError", {
  ...baseApiErrorFields,
  status: Schema.Literal(409),
}) {
  override readonly [ErrorReporter.ignore] = true;
}

export class PayloadTooLargeError extends Schema.TaggedError<PayloadTooLargeError>()(
  "PayloadTooLargeError",
  {
    ...baseApiErrorFields,
    status: Schema.Literal(413),
  },
) {
  override readonly [ErrorReporter.ignore] = true;
}

export class UnsupportedMediaTypeError extends Schema.TaggedError<UnsupportedMediaTypeError>()(
  "UnsupportedMediaTypeError",
  {
    ...baseApiErrorFields,
    status: Schema.Literal(415),
  },
) {
  override readonly [ErrorReporter.ignore] = true;
}

export class ValidationError extends Schema.TaggedError<ValidationError>()("ValidationError", {
  ...baseApiErrorFields,
  status: Schema.Literal(422),
  issues: Schema.Array(ApiErrorDetailIssueSchema),
}) {
  override readonly [ErrorReporter.ignore] = true;
}

export class RateLimitedError extends Schema.TaggedError<RateLimitedError>()("RateLimitedError", {
  ...baseApiErrorFields,
  status: Schema.Literal(429),
}) {
  override readonly [ErrorReporter.ignore] = true;
}

export class InternalServerError extends Schema.TaggedError<InternalServerError>()(
  "InternalServerError",
  {
    ...baseApiErrorFields,
    status: Schema.Literal(500),
  },
) {
  override readonly [ErrorReporter.severity] = "Error" as const;

  override get [ErrorReporter.attributes](): Readonly<Record<string, unknown>> {
    return {
      status: this.status,
      code: this.code,
      requestId: this.requestId,
    };
  }
}

export class ServiceUnavailableError extends Schema.TaggedError<ServiceUnavailableError>()(
  "ServiceUnavailableError",
  {
    ...baseApiErrorFields,
    status: Schema.Literal(503),
    data: Schema.optional(Schema.Unknown),
  },
) {
  override readonly [ErrorReporter.severity] = "Error" as const;

  override get [ErrorReporter.attributes](): Readonly<Record<string, unknown>> {
    return {
      status: this.status,
      code: this.code,
      requestId: this.requestId,
    };
  }
}

export class SchemaDecodeError extends Data.TaggedError("SchemaDecodeError")<{
  readonly path: string;
  readonly cause: unknown;
  readonly requestId?: string | undefined;
}> {
  override readonly [ErrorReporter.severity] = "Error" as const;

  override get [ErrorReporter.attributes](): Readonly<Record<string, unknown>> {
    return {
      path: this.path,
      ...(this.requestId !== undefined ? { requestId: this.requestId } : {}),
    };
  }
}

export class UnknownError extends Data.TaggedError("UnknownError")<{
  readonly message: string;
  readonly status?: number | undefined;
  readonly code?: string | undefined;
  readonly requestId?: string | undefined;
  readonly cause?: unknown;
}> {
  override readonly [ErrorReporter.severity] = "Error" as const;

  override get [ErrorReporter.attributes](): Readonly<Record<string, unknown>> {
    return {
      ...(this.status !== undefined ? { status: this.status } : {}),
      ...(this.code !== undefined ? { code: this.code } : {}),
      ...(this.requestId !== undefined ? { requestId: this.requestId } : {}),
    };
  }
}

/**
 * Typed storage upload error for presigned `PUT` transfers (`ADR-0006`, `ADR-0009`).
 * - Dynamic `[ErrorReporter.ignore]`: `true` on expected `4xx` responses, `false` on `5xx`/network.
 * - Dynamic `[ErrorReporter.severity]`: `"Error"` on `5xx` or network failures (`status === null`).
 * - `[ErrorReporter.attributes]` emits ONLY `{ "http.status_code", "storage.error_code", "storage.network_error" }`,
 *   strictly omitting `uploadUrl` (which contains bearer-like signatures) and `originalName`.
 */
export class StorageUploadError extends Schema.TaggedError<StorageUploadError>()(
  "StorageUploadError",
  {
    status: Schema.NullOr(Schema.Number),
    code: Schema.NullOr(Schema.String),
    message: Schema.String,
    isNetworkError: Schema.Boolean,
  },
) {
  override get [ErrorReporter.ignore](): boolean {
    return this.status !== null && this.status >= 400 && this.status < 500;
  }

  override get [ErrorReporter.severity](): "Error" | "Info" {
    return this.status === null || this.status >= 500 ? "Error" : "Info";
  }

  override get [ErrorReporter.attributes](): Readonly<Record<string, unknown>> {
    return {
      "http.status_code": this.status,
      "storage.error_code": this.code,
      "storage.network_error": this.isNetworkError,
    };
  }
}

/**
 * Non-`Defect` typed error representing an external XHR abort (`xhr.onabort`) (`ADR-0009`).
 */
export class UploadAbortedError extends Schema.TaggedError<UploadAbortedError>()(
  "UploadAbortedError",
  {
    message: Schema.String,
  },
) {
  override readonly [ErrorReporter.ignore] = true;
}

export type HttpApiError =
  | BadRequestError
  | UnauthorizedError
  | ForbiddenError
  | NotFoundError
  | ConflictError
  | PayloadTooLargeError
  | UnsupportedMediaTypeError
  | ValidationError
  | RateLimitedError
  | InternalServerError
  | ServiceUnavailableError;

export type AnyApiError = HttpApiError | SchemaDecodeError | UnknownError;

export type ApiErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 500 | 503;

export type OpenApiTagToDomainError<Tag extends string> = Tag extends `${string}400`
  ? BadRequestError
  : Tag extends `${string}401`
    ? UnauthorizedError
    : Tag extends `${string}403`
      ? ForbiddenError
      : Tag extends `${string}404`
        ? NotFoundError
        : Tag extends `${string}409`
          ? ConflictError
          : Tag extends `${string}413`
            ? PayloadTooLargeError
            : Tag extends `${string}415`
              ? UnsupportedMediaTypeError
              : Tag extends `${string}422`
                ? ValidationError
                : Tag extends `${string}429`
                  ? RateLimitedError
                  : Tag extends `${string}500`
                    ? InternalServerError
                    : Tag extends `${string}503`
                      ? ServiceUnavailableError
                      : UnknownError;

export type InfrastructureApiError =
  | RateLimitedError
  | InternalServerError
  | ServiceUnavailableError
  | SchemaDecodeError
  | UnknownError;

/**
 * Type-preserving error union mapper for `@effect/openapi-generator` operations.
 * Keeps per-endpoint error unions narrow while remaining runtime-sound with respect
 * to infrastructure statuses (`429`, `500`, `503`), decode failures, and unexpected
 * undeclared HTTP status codes (`UnknownError`) so `Effect.catchTags` / `Match.valueTags`
 * retain compile-time AND runtime exhaustiveness.
 */
export type MapOpenApiError<E> =
  E extends HonoOpenApiClientError<infer Tag, unknown>
    ? OpenApiTagToDomainError<Tag>
    : E extends Schema.SchemaError
      ? SchemaDecodeError
      : E extends HttpClientError.HttpClientError
        ? InfrastructureApiError
        : E extends AnyApiError
          ? E
          : UnknownError;

const DEFAULT_CODES: Readonly<Record<number, string>> = {
  400: "BAD_REQUEST",
  401: "UNAUTHORIZED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  413: "PAYLOAD_TOO_LARGE",
  415: "UNSUPPORTED_MEDIA_TYPE",
  422: "VALIDATION_ERROR",
  429: "RATE_LIMIT_EXCEEDED",
  500: "INTERNAL_SERVER_ERROR",
  503: "SERVICE_UNAVAILABLE",
};

const DEFAULT_MESSAGES: Readonly<Record<number, string>> = {
  400: "Bad request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not found",
  409: "Conflict",
  413: "Payload too large",
  415: "Unsupported media type",
  422: "Validation failed",
  429: "Too many requests",
  500: "Internal server error",
  503: "Service unavailable",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return undefined;
}

function readHeaderValue(
  headers: Readonly<Record<string, string | undefined>> | undefined,
  name: string,
): string | undefined {
  if (headers === undefined) {
    return undefined;
  }
  const lower = name.toLowerCase();
  const direct = headers[lower] ?? headers[name];
  if (direct !== undefined) {
    return readNonEmptyString(direct);
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return readNonEmptyString(value);
    }
  }
  return undefined;
}

function extractValidationIssues(raw: unknown): ReadonlyArray<ApiErrorDetailIssue> {
  if (!Array.isArray(raw)) {
    return [];
  }

  const issues: Array<ApiErrorDetailIssue> = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      continue;
    }
    const code = readNonEmptyString(item.code);
    const message = readNonEmptyString(item.message);
    const rawPath = item.path;
    const path = Array.isArray(rawPath)
      ? rawPath.filter(
          (segment): segment is string | number =>
            typeof segment === "string" || typeof segment === "number",
        )
      : undefined;

    issues.push({
      ...(code !== undefined ? { code } : {}),
      ...(path !== undefined ? { path } : {}),
      ...(message !== undefined ? { message } : {}),
    });
  }
  return issues;
}

export interface NormalizeStatusErrorInput {
  readonly status: number;
  readonly body?: unknown;
  readonly responseHeaders?: Readonly<Record<string, string | undefined>> | undefined;
  readonly requestHeaders?: Readonly<Record<string, string | undefined>> | undefined;
  readonly cause?: unknown;
}

/**
 * Shared multi-envelope normalizer decoding:
 * 1. Hono `{ error: { code, message, requestId, details? } }`
 * 2. Better Auth flat `{ code?, message }`
 * 3. `GET /ready` `503` `{ status, timestamp, checks }` (preserved on `ServiceUnavailableError.data`)
 */
export function normalizeStatusError(
  input: NormalizeStatusErrorInput,
): HttpApiError | UnknownError {
  const { status, body, responseHeaders, requestHeaders, cause } = input;
  const bodyObj = isRecord(body) ? body : undefined;
  const honoError = bodyObj !== undefined && isRecord(bodyObj.error) ? bodyObj.error : undefined;

  const requestId =
    readNonEmptyString(honoError?.requestId) ??
    readNonEmptyString(bodyObj?.requestId) ??
    readHeaderValue(responseHeaders, "x-request-id") ??
    readHeaderValue(requestHeaders, "x-request-id") ??
    "unknown";

  const code =
    readNonEmptyString(honoError?.code) ??
    readNonEmptyString(bodyObj?.code) ??
    DEFAULT_CODES[status] ??
    `HTTP_${status}`;

  const message =
    readNonEmptyString(honoError?.message) ??
    readNonEmptyString(bodyObj?.message) ??
    (typeof body === "string" ? readNonEmptyString(body) : undefined) ??
    DEFAULT_MESSAGES[status] ??
    `HTTP error ${status}`;

  const details = honoError !== undefined ? honoError.details : bodyObj?.details;
  const optionalDetails = details !== undefined ? { details } : {};

  switch (status) {
    case 400:
      return new BadRequestError({ status: 400, code, message, requestId, ...optionalDetails });
    case 401:
      return new UnauthorizedError({ status: 401, code, message, requestId, ...optionalDetails });
    case 403:
      return new ForbiddenError({ status: 403, code, message, requestId, ...optionalDetails });
    case 404:
      return new NotFoundError({ status: 404, code, message, requestId, ...optionalDetails });
    case 409:
      return new ConflictError({ status: 409, code, message, requestId, ...optionalDetails });
    case 413:
      return new PayloadTooLargeError({
        status: 413,
        code,
        message,
        requestId,
        ...optionalDetails,
      });
    case 415:
      return new UnsupportedMediaTypeError({
        status: 415,
        code,
        message,
        requestId,
        ...optionalDetails,
      });
    case 422: {
      const rawIssues = details ?? honoError?.issues ?? bodyObj?.issues;
      return new ValidationError({
        status: 422,
        code,
        message,
        requestId,
        ...optionalDetails,
        issues: extractValidationIssues(rawIssues),
      });
    }
    case 429:
      return new RateLimitedError({ status: 429, code, message, requestId, ...optionalDetails });
    case 500:
      return new InternalServerError({ status: 500, code, message, requestId, ...optionalDetails });
    case 503:
      return new ServiceUnavailableError({
        status: 503,
        code,
        message,
        requestId,
        ...optionalDetails,
        ...(body !== undefined ? { data: body } : {}),
      });
    default:
      return new UnknownError({
        status,
        code,
        message,
        requestId,
        ...(cause !== undefined ? { cause } : body !== undefined ? { cause: body } : {}),
      });
  }
}

function readResponseBodySafe(
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<unknown> {
  return response.json.pipe(
    Effect.catch(() =>
      response.text.pipe(
        Effect.map((text) => (text.trim().length > 0 ? text : undefined)),
        Effect.catch(() => Effect.succeed(undefined)),
      ),
    ),
  );
}

/**
 * Decodes any non-2xx `HttpClientResponse` into the canonical 11-status error taxonomy.
 * Shared across `ApiClient`, `AuthClient`, and SSE streams.
 */
export function normalizeHttpResponseError(
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<HttpApiError | UnknownError> {
  return Effect.map(readResponseBodySafe(response), (body) =>
    normalizeStatusError({
      status: response.status,
      body,
      responseHeaders: response.headers,
      requestHeaders: response.request.headers,
    }),
  );
}

interface OpenApiClientErrorLike {
  readonly _tag: string;
  readonly request: { readonly headers: Readonly<Record<string, string | undefined>> };
  readonly response: {
    readonly status: number;
    readonly headers: Readonly<Record<string, string | undefined>>;
  };
  readonly cause: unknown;
}

function isOpenApiClientError(error: unknown): error is OpenApiClientErrorLike {
  if (!isRecord(error)) {
    return false;
  }
  return (
    typeof error._tag === "string" &&
    "cause" in error &&
    isRecord(error.response) &&
    typeof error.response.status === "number" &&
    isRecord(error.response.headers) &&
    isRecord(error.request) &&
    isRecord(error.request.headers)
  );
}

function isAnyApiError(error: unknown): error is AnyApiError {
  return (
    error instanceof BadRequestError ||
    error instanceof UnauthorizedError ||
    error instanceof ForbiddenError ||
    error instanceof NotFoundError ||
    error instanceof ConflictError ||
    error instanceof PayloadTooLargeError ||
    error instanceof UnsupportedMediaTypeError ||
    error instanceof ValidationError ||
    error instanceof RateLimitedError ||
    error instanceof InternalServerError ||
    error instanceof ServiceUnavailableError ||
    error instanceof SchemaDecodeError ||
    error instanceof UnknownError
  );
}

export function isInfrastructureApiError(error: AnyApiError): error is InfrastructureApiError {
  return (
    error._tag === "RateLimitedError" ||
    error._tag === "InternalServerError" ||
    error._tag === "ServiceUnavailableError" ||
    error._tag === "SchemaDecodeError" ||
    error._tag === "UnknownError"
  );
}

/**
 * Clamps an undeclared HTTP status error (which arrived via `HttpClientError.StatusCodeError`
 * rather than a declared `HonoOpenApiClientError`) into `InfrastructureApiError` so
 * `MapOpenApiError<E>` remains strictly sound for exhaustive `Match.valueTags` / `Effect.catchTags`.
 */
export function clampUndeclaredStatusError(error: AnyApiError): InfrastructureApiError {
  if (isInfrastructureApiError(error)) {
    return error;
  }
  return new UnknownError({
    status: error.status,
    code: error.code,
    message: error.message,
    requestId: error.requestId,
    cause: error,
  });
}

/**
 * Normalizes any failure from `@effect/openapi-generator`, `HttpClient`, or `Schema`
 * into the unified `AnyApiError` domain taxonomy.
 */
export function normalizeClientFailure(
  error: unknown,
  path = "unknown",
): Effect.Effect<AnyApiError> {
  if (isAnyApiError(error)) {
    return Effect.succeed(error);
  }

  if (isOpenApiClientError(error)) {
    return Effect.succeed(
      normalizeStatusError({
        status: error.response.status,
        body: error.cause,
        responseHeaders: error.response.headers,
        requestHeaders: error.request.headers,
        cause: error,
      }),
    );
  }

  if (Schema.isSchemaError(error)) {
    return Effect.succeed(new SchemaDecodeError({ path, cause: error }));
  }

  if (HttpClientError.isHttpClientError(error)) {
    const requestId =
      readHeaderValue(error.response?.headers, "x-request-id") ??
      readHeaderValue(error.request.headers, "x-request-id");

    switch (error.reason._tag) {
      case "StatusCodeError":
        return normalizeHttpResponseError(error.reason.response);
      case "DecodeError":
        return Effect.succeed(
          new SchemaDecodeError({
            path: error.request.url || path,
            cause: error.reason.cause ?? error,
            ...(requestId !== undefined ? { requestId } : {}),
          }),
        );
      default:
        return Effect.succeed(
          new UnknownError({
            message: error.message || "Network transport failure",
            ...(requestId !== undefined ? { requestId } : {}),
            cause: error,
          }),
        );
    }
  }

  return Effect.succeed(
    new UnknownError({
      message: error instanceof Error ? error.message : String(error),
      cause: error,
    }),
  );
}

export function isInvalidCursorError(error: unknown): error is BadRequestError {
  if (!isRecord(error)) {
    return false;
  }
  return (
    (error._tag === "BadRequestError" || error.status === 400) && error.code === "INVALID_CURSOR"
  );
}

export function getNextCursorParam(lastPage: {
  readonly meta?: {
    readonly nextCursor?: string | null | undefined;
    readonly hasMore?: boolean | undefined;
  };
}): string | undefined {
  const nextCursor = lastPage.meta?.nextCursor;
  if (lastPage.meta?.hasMore === true && typeof nextCursor === "string" && nextCursor.length > 0) {
    return nextCursor;
  }
  return undefined;
}

export interface ParseStorageUploadErrorInput {
  readonly status: number | null;
  readonly responseText?: string | null | undefined;
  readonly isNetworkError?: boolean | undefined;
  readonly fallbackMessage?: string | undefined;
}

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

function extractXmlTag(xml: string, tagName: string): string | undefined {
  const match = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, "i").exec(xml);
  if (match?.[1] === undefined) {
    return undefined;
  }
  return readNonEmptyString(decodeXmlEntities(match[1]));
}

/**
 * Defensively parses JSON (`{ error: { code, message } }` or flat `{ code, message }`)
 * and S3/R2 XML (`<Error><Code>...</Code><Message>...</Message></Error>`) storage error
 * responses into a `StorageUploadError` without capturing `uploadUrl` or `originalName`.
 */
export function parseStorageUploadError(input: ParseStorageUploadErrorInput): StorageUploadError {
  const isNetworkError = input.isNetworkError === true || input.status === null;
  const status = input.status;
  const trimmed = typeof input.responseText === "string" ? input.responseText.trim() : "";

  if (isNetworkError || status === null) {
    return new StorageUploadError({
      status: null,
      code: "NETWORK_ERROR",
      message: input.fallbackMessage ?? "Storage upload failed due to a network or CORS error.",
      isNetworkError: true,
    });
  }

  if (trimmed.length > 0) {
    if (trimmed.startsWith("{")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (isRecord(parsed)) {
          const nested = isRecord(parsed.error) ? parsed.error : undefined;
          const code = readNonEmptyString(nested?.code) ?? readNonEmptyString(parsed.code) ?? null;
          const message =
            readNonEmptyString(nested?.message) ??
            readNonEmptyString(parsed.message) ??
            input.fallbackMessage ??
            `Storage upload failed with HTTP ${status}.`;
          return new StorageUploadError({
            status,
            code,
            message,
            isNetworkError: false,
          });
        }
      } catch {
        // Fall through to XML / plain text fallback.
      }
    }

    if (trimmed.startsWith("<")) {
      const xmlCode = extractXmlTag(trimmed, "Code") ?? null;
      const xmlMessage = extractXmlTag(trimmed, "Message");
      if (xmlCode !== null || xmlMessage !== undefined) {
        return new StorageUploadError({
          status,
          code: xmlCode,
          message:
            xmlMessage ??
            input.fallbackMessage ??
            `Storage upload failed (${xmlCode ?? `HTTP ${status}`}).`,
          isNetworkError: false,
        });
      }
    }
  }

  return new StorageUploadError({
    status,
    code: DEFAULT_CODES[status] ?? `HTTP_${status}`,
    message:
      (trimmed.length > 0 && !trimmed.startsWith("<") ? trimmed : undefined) ??
      input.fallbackMessage ??
      DEFAULT_MESSAGES[status] ??
      `Storage upload failed with HTTP ${status}.`,
    isNetworkError: false,
  });
}
