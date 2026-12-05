import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpClientError from "effect/http/HttpClientError";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { reportDomainOrDefectError } from "#shared/observability/error-reporting";
import {
  type AnyApiError,
  clampUndeclaredStatusError,
  type MapOpenApiError,
  normalizeClientFailure,
} from "./errors.ts";
import {
  type CompleteFileUpload200,
  type CompleteFileUploadPathParams,
  type CreateTask201,
  type CreateTaskRequestJson,
  type DeleteFilePathParams,
  type DeleteTaskPathParams,
  type DownloadFilePathParams,
  type GetFileUrl200,
  type GetFileUrlPathParams,
  type GetHealth200,
  type GetMe200,
  type GetReady200,
  type GetRoot200,
  type GetTask200,
  type GetTaskPathParams,
  type HonoOpenApiClient,
  type ListFiles200,
  type ListFilesParams,
  type ListTasks200,
  type ListTasksParams,
  make as makeGeneratedClient,
  type OperationConfig,
  type PresignFileUpload201,
  type PresignFileUploadRequestJson,
  type UpdateMe200,
  type UpdateMeRequestJson,
  type UpdateTask200,
  type UpdateTaskPathParams,
  type UpdateTaskRequestJson,
  type UploadFile201,
  type UploadFileRequestFormData,
  type WithOptionalResponse,
} from "./generated/client.ts";
import { ApiHttpClient } from "./http-client.ts";
import { UnauthorizedHandler, type UnauthorizedHandlerShape } from "./unauthorized-handler.ts";

type RawClient = HonoOpenApiClient;

type OpError<
  K extends Exclude<keyof RawClient, "httpClient" | "live" | "liveSse" | "downloadFileStream">,
> = MapOpenApiError<Effect.Error<ReturnType<RawClient[K]>>>;

function wrapApiEffect<A, E>(
  effect: Effect.Effect<A, E>,
  operationPath: string,
  unauthorizedHandler: UnauthorizedHandlerShape,
): Effect.Effect<A, MapOpenApiError<E>> {
  return effect.pipe(
    Effect.catch((rawError) =>
      Effect.flatMap(normalizeClientFailure(rawError, operationPath), (normalized) => {
        // When `rawError` arrived via `HttpClientError` (an undeclared HTTP status from
        // `orElse: unexpectedStatus`), clamp any non-infrastructure status into `UnknownError`
        // so the emitted runtime value is strictly a member of `MapOpenApiError<E>`.
        const soundError: AnyApiError = HttpClientError.isHttpClientError(rawError)
          ? clampUndeclaredStatusError(normalized)
          : normalized;
        const mapped = soundError as MapOpenApiError<E>;
        const reportStep = reportDomainOrDefectError(soundError, { operation: operationPath });
        if (normalized._tag === "UnauthorizedError") {
          return reportStep.pipe(
            Effect.flatMap(() => unauthorizedHandler.onUnauthorized(normalized)),
            Effect.flatMap(() => Effect.fail(mapped)),
          );
        }
        return Effect.flatMap(reportStep, () => Effect.fail(mapped));
      }),
    ),
  );
}

function wrapApiStream<A, E>(
  stream: Stream.Stream<A, E>,
  operationPath: string,
  unauthorizedHandler: UnauthorizedHandlerShape,
): Stream.Stream<A, AnyApiError> {
  return stream.pipe(
    Stream.catch((rawError) =>
      Stream.unwrap(
        Effect.map(
          normalizeClientFailure(rawError, operationPath),
          (normalized: AnyApiError): Stream.Stream<never, AnyApiError> => {
            const reportStep = reportDomainOrDefectError(normalized, { operation: operationPath });
            if (normalized._tag === "UnauthorizedError") {
              return Stream.unwrap(
                reportStep.pipe(
                  Effect.flatMap(() => unauthorizedHandler.onUnauthorized(normalized)),
                  Effect.as(Stream.fail(normalized)),
                ),
              );
            }
            return Stream.unwrap(Effect.as(reportStep, Stream.fail(normalized)));
          },
        ),
      ),
    ),
  );
}

export interface ApiClientShape {
  readonly getRoot: <Config extends OperationConfig | undefined = undefined>(options?: {
    readonly config?: Config;
  }) => Effect.Effect<WithOptionalResponse<GetRoot200, Config>, OpError<"getRoot">>;
  readonly getHealth: <Config extends OperationConfig | undefined = undefined>(options?: {
    readonly config?: Config;
  }) => Effect.Effect<WithOptionalResponse<GetHealth200, Config>, OpError<"getHealth">>;
  readonly getReady: <Config extends OperationConfig | undefined = undefined>(options?: {
    readonly config?: Config;
  }) => Effect.Effect<WithOptionalResponse<GetReady200, Config>, OpError<"getReady">>;
  readonly getMe: <Config extends OperationConfig | undefined = undefined>(options?: {
    readonly config?: Config;
  }) => Effect.Effect<WithOptionalResponse<GetMe200, Config>, OpError<"getMe">>;
  readonly updateMe: <Config extends OperationConfig | undefined = undefined>(options: {
    readonly payload: typeof UpdateMeRequestJson.Encoded;
    readonly config?: Config;
  }) => Effect.Effect<WithOptionalResponse<UpdateMe200, Config>, OpError<"updateMe">>;
  readonly listTasks: <Config extends OperationConfig | undefined = undefined>(options?: {
    readonly params?: typeof ListTasksParams.Encoded | undefined;
    readonly config?: Config;
  }) => Effect.Effect<WithOptionalResponse<ListTasks200, Config>, OpError<"listTasks">>;
  readonly createTask: <Config extends OperationConfig | undefined = undefined>(options: {
    readonly payload: typeof CreateTaskRequestJson.Encoded;
    readonly config?: Config;
  }) => Effect.Effect<WithOptionalResponse<CreateTask201, Config>, OpError<"createTask">>;
  readonly getTask: <Config extends OperationConfig | undefined = undefined>(
    id: (typeof GetTaskPathParams.Encoded)["id"],
    options?: { readonly config?: Config },
  ) => Effect.Effect<WithOptionalResponse<GetTask200, Config>, OpError<"getTask">>;
  readonly updateTask: <Config extends OperationConfig | undefined = undefined>(
    id: (typeof UpdateTaskPathParams.Encoded)["id"],
    options: {
      readonly payload: typeof UpdateTaskRequestJson.Encoded;
      readonly config?: Config;
    },
  ) => Effect.Effect<WithOptionalResponse<UpdateTask200, Config>, OpError<"updateTask">>;
  readonly deleteTask: <Config extends OperationConfig | undefined = undefined>(
    id: (typeof DeleteTaskPathParams.Encoded)["id"],
    options?: { readonly config?: Config },
  ) => Effect.Effect<WithOptionalResponse<void, Config>, OpError<"deleteTask">>;
  readonly listFiles: <Config extends OperationConfig | undefined = undefined>(options?: {
    readonly params?: typeof ListFilesParams.Encoded | undefined;
    readonly config?: Config;
  }) => Effect.Effect<WithOptionalResponse<ListFiles200, Config>, OpError<"listFiles">>;
  readonly uploadFile: <Config extends OperationConfig | undefined = undefined>(options: {
    readonly payload: typeof UploadFileRequestFormData.Encoded;
    readonly config?: Config;
  }) => Effect.Effect<WithOptionalResponse<UploadFile201, Config>, OpError<"uploadFile">>;
  readonly presignFileUpload: <Config extends OperationConfig | undefined = undefined>(options: {
    readonly payload: typeof PresignFileUploadRequestJson.Encoded;
    readonly config?: Config;
  }) => Effect.Effect<
    WithOptionalResponse<PresignFileUpload201, Config>,
    OpError<"presignFileUpload">
  >;
  readonly completeFileUpload: <Config extends OperationConfig | undefined = undefined>(
    id: (typeof CompleteFileUploadPathParams.Encoded)["id"],
    options?: { readonly config?: Config },
  ) => Effect.Effect<
    WithOptionalResponse<CompleteFileUpload200, Config>,
    OpError<"completeFileUpload">
  >;
  readonly downloadFile: <Config extends OperationConfig | undefined = undefined>(
    id: (typeof DownloadFilePathParams.Encoded)["id"],
    options?: { readonly config?: Config },
  ) => Effect.Effect<WithOptionalResponse<Uint8Array, Config>, OpError<"downloadFile">>;
  readonly downloadFileStream: (
    id: (typeof DownloadFilePathParams.Encoded)["id"],
  ) => Stream.Stream<Uint8Array, AnyApiError>;
  readonly getFileUrl: <Config extends OperationConfig | undefined = undefined>(
    id: (typeof GetFileUrlPathParams.Encoded)["id"],
    options?: { readonly config?: Config },
  ) => Effect.Effect<WithOptionalResponse<GetFileUrl200, Config>, OpError<"getFileUrl">>;
  readonly deleteFile: <Config extends OperationConfig | undefined = undefined>(
    id: (typeof DeleteFilePathParams.Encoded)["id"],
    options?: { readonly config?: Config },
  ) => Effect.Effect<WithOptionalResponse<void, Config>, OpError<"deleteFile">>;
}

function makeApiClient(
  raw: RawClient,
  unauthorizedHandler: UnauthorizedHandlerShape,
): ApiClientShape {
  return {
    getRoot: (options) =>
      wrapApiEffect(raw.getRoot(options), "GET /", unauthorizedHandler) as never,
    getHealth: (options) =>
      wrapApiEffect(raw.getHealth(options), "GET /health", unauthorizedHandler) as never,
    getReady: (options) =>
      wrapApiEffect(raw.getReady(options), "GET /ready", unauthorizedHandler) as never,
    getMe: (options) =>
      wrapApiEffect(raw.getMe(options), "GET /api/v1/me", unauthorizedHandler) as never,
    updateMe: (options) =>
      wrapApiEffect(raw.updateMe(options), "PATCH /api/v1/me", unauthorizedHandler) as never,
    listTasks: (options) =>
      wrapApiEffect(raw.listTasks(options), "GET /api/v1/tasks", unauthorizedHandler) as never,
    createTask: (options) =>
      wrapApiEffect(raw.createTask(options), "POST /api/v1/tasks", unauthorizedHandler) as never,
    getTask: (id, options) =>
      wrapApiEffect(
        raw.getTask(id, options),
        `GET /api/v1/tasks/${id}`,
        unauthorizedHandler,
      ) as never,
    updateTask: (id, options) =>
      wrapApiEffect(
        raw.updateTask(id, options),
        `PATCH /api/v1/tasks/${id}`,
        unauthorizedHandler,
      ) as never,
    deleteTask: (id, options) =>
      wrapApiEffect(
        raw.deleteTask(id, options),
        `DELETE /api/v1/tasks/${id}`,
        unauthorizedHandler,
      ) as never,
    listFiles: (options) =>
      wrapApiEffect(raw.listFiles(options), "GET /api/v1/files", unauthorizedHandler) as never,
    uploadFile: (options) =>
      wrapApiEffect(raw.uploadFile(options), "POST /api/v1/files", unauthorizedHandler) as never,
    presignFileUpload: (options) =>
      wrapApiEffect(
        raw.presignFileUpload(options),
        "POST /api/v1/files/presign",
        unauthorizedHandler,
      ) as never,
    completeFileUpload: (id, options) =>
      wrapApiEffect(
        raw.completeFileUpload(id, options),
        `POST /api/v1/files/${id}/complete`,
        unauthorizedHandler,
      ) as never,
    downloadFile: (id, options) =>
      wrapApiEffect(
        raw.downloadFile(id, options),
        `GET /api/v1/files/${id}/download`,
        unauthorizedHandler,
      ) as never,
    downloadFileStream: (id) =>
      wrapApiStream(
        raw.downloadFileStream(id),
        `GET /api/v1/files/${id}/download`,
        unauthorizedHandler,
      ),
    getFileUrl: (id, options) =>
      wrapApiEffect(
        raw.getFileUrl(id, options),
        `GET /api/v1/files/${id}/url`,
        unauthorizedHandler,
      ) as never,
    deleteFile: (id, options) =>
      wrapApiEffect(
        raw.deleteFile(id, options),
        `DELETE /api/v1/files/${id}`,
        unauthorizedHandler,
      ) as never,
  };
}

/**
 * Encapsulated OpenAPI `ApiClient` Effect `Service` (`ADR-0002`).
 * - Wraps `@effect/openapi-generator`'s generated client without leaking raw `make(...)`
 * - Omits the incompatible generated `liveSse` (and `live`) methods
 * - Maps all failures through `normalizeClientFailure` preserving narrow `MapOpenApiError<E>` unions
 * - Invokes `UnauthorizedHandler` on `401` while letting `403` propagate untouched
 */
export class ApiClient extends Context.Service<ApiClient, ApiClientShape>()("@app/ApiClient") {
  static readonly layer: Layer.Layer<ApiClient, never, ApiHttpClient | UnauthorizedHandler> =
    Layer.effect(
      ApiClient,
      Effect.gen(function* () {
        const httpClient = yield* ApiHttpClient;
        const unauthorizedHandler = yield* UnauthorizedHandler;
        return makeApiClient(makeGeneratedClient(httpClient), unauthorizedHandler);
      }),
    );
}
