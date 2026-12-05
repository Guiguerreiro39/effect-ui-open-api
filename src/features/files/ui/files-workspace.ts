import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as Router from "@effect/ui/Router";
import * as Subscription from "@effect/ui/Subscription";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Trash2 } from "lucide";
import {
  DeleteFileCommand,
  DownloadDirectCommand,
  DownloadPresignedCommand,
  EvictUploadFileCommand,
  FileRecordSchema,
  FilesLayer,
  type FilesListArgs,
  FilesListQuery,
  FilesListResponseSchema,
  PickedFileMetaSchema,
  RetryFilesListCommand,
  StagedPickedFileSchema,
  UploadFileCommand,
  UploadFileEventSchema,
} from "#features/files/api/files";
import {
  applyUploadFileEvent,
  clearFinishedUploads,
  dismissUploadItem,
  markUploadCanceled,
  prepareUploadRetry,
  type UploadQueueItem,
  UploadQueueItemSchema,
} from "#features/files/model/queue";
import {
  describeFileDropRejection,
  resolveUploadStrategy,
  summarizeBatchRejectionAlert,
  UploadStrategySchema,
  validateUploadFile,
} from "#features/files/model/upload-rules";
import { FileDropzone } from "#features/files/ui/file-dropzone";
import { FileList } from "#features/files/ui/file-list";
import { StrategySwitcher } from "#features/files/ui/strategy-switcher";
import { UploadProgressList } from "#features/files/ui/upload-progress";
import { isInvalidCursorError } from "#shared/api/errors";
import { UploadFileRegistry } from "#shared/api/upload-file-registry";
import { canReadAny, clampResourceScope } from "#shared/auth/rbac";
import { SessionProvider } from "#shared/auth/session-provider";
import { AppRoute, ResourceScopeSchema } from "#shared/routing/routes";
import {
  AlertDialog,
  alertDialogBackdropClass,
  alertDialogDescriptionClass,
  alertDialogFooterClass,
  alertDialogPopupClass,
  alertDialogPortalClass,
  alertDialogTitleClass,
  alertDialogViewportClass,
} from "#shared/ui/alert-dialog";
import { Button } from "#shared/ui/button";
import {
  cardClass,
  cardContentClass,
  cardDescriptionClass,
  cardHeaderClass,
  cardTitleClass,
} from "#shared/ui/card";
import { FileDropRejectReason } from "#shared/ui/file-drop";
import { Icon } from "#shared/ui/icon";
import { Spinner } from "#shared/ui/spinner";

export const FilesRoute = AppRoute.subset(["Files"]);
export type FilesRoute = typeof FilesRoute.Type;

export const FilesWorkspaceProps = Schema.Struct({
  route: FilesRoute,
  canReadAll: Schema.optional(Schema.Boolean),
});
export type FilesWorkspaceProps = typeof FilesWorkspaceProps.Type;

export const DownloadKindSchema = Schema.Literals(["direct", "presigned"]);
export type DownloadKind = typeof DownloadKindSchema.Type;

/**
 * Strictly `Schema`-serializable TEA `Model` for `FilesWorkspace` (`ADR-0009`, `ADR-0010`).
 * Zero `File`, `AbortController`, `Set`, `Map`, `Date`, or `Error` instances.
 */
export const FilesWorkspaceModel = Schema.Struct({
  strategy: UploadStrategySchema,
  uploadQueue: Schema.Array(UploadQueueItemSchema),
  nextUploadSeq: Schema.Number,
  validationAlert: Schema.Option(Schema.String),
  confirmDeleteFile: Schema.Option(FileRecordSchema),
  deletingIds: Schema.Array(Schema.String),
  downloadingById: Schema.Record(Schema.String, DownloadKindSchema),
  cursorHistory: Schema.Array(Schema.NullOr(Schema.String)),
  cachedPage: Schema.NullOr(FilesListResponseSchema),
  queryError: Schema.Option(Schema.String),
  retryingQuery: Schema.Boolean,
});
export type FilesWorkspaceModel = typeof FilesWorkspaceModel.Type;

export const FilesWorkspaceMessage = UiSchema.TaggedEnum({
  SyncedFilesList: { page: FilesListResponseSchema },
  FailedFilesList: {
    message: Schema.String,
    invalidCursor: Schema.Boolean,
  },
  ClickedRetryList: {},
  ClickedRefreshList: {},
  SelectedStrategy: { strategy: UploadStrategySchema },
  PickedFiles: { files: Schema.Array(StagedPickedFileSchema) },
  RejectedFiles: {
    files: Schema.Array(PickedFileMetaSchema),
    reason: FileDropRejectReason,
  },
  DismissedValidationAlert: {},
  ReceivedUploadEvent: { event: UploadFileEventSchema },
  ClickedCancelUpload: { uploadId: Schema.String },
  ClickedRetryUpload: { uploadId: Schema.String },
  ClickedDismissUpload: { uploadId: Schema.String },
  ClickedClearFinishedUploads: {},
  ClickedDownloadDirect: { file: FileRecordSchema },
  ClickedDownloadPresigned: { file: FileRecordSchema },
  SettledDownload: { fileId: Schema.String },
  RequestedDeleteFile: { file: FileRecordSchema },
  ClosedDeleteDialog: {},
  ConfirmedDeleteFile: {},
  SettledDeleteFile: { fileId: Schema.String },
  SelectedScope: { scope: ResourceScopeSchema },
  SelectedUserFilter: { userId: Schema.String },
  ClearedUserFilter: {},
  ClickedNextPage: { nextCursor: Schema.String },
  ClickedPreviousPage: {},
  ClickedFirstPage: {},
});
export type FilesWorkspaceMessage = typeof FilesWorkspaceMessage.Type;

function resolveEffectiveQueryParams(
  route: FilesRoute,
  canReadAllFiles: boolean,
): {
  readonly scope: "own" | "all";
  readonly userId: string | undefined;
  readonly args: FilesListArgs;
} {
  const scope: "own" | "all" = route.search.scope === "all" && canReadAllFiles ? "all" : "own";
  const userId = canReadAllFiles ? route.search.userId : undefined;
  return {
    scope,
    userId,
    args: {
      ...(route.search.cursor !== undefined ? { cursor: route.search.cursor } : {}),
      ...(route.search.limit !== undefined ? { limit: route.search.limit } : {}),
      scope,
      ...(userId !== undefined ? { userId } : {}),
    },
  };
}

function extractQueryErrorMessage(cause: unknown): {
  readonly message: string;
  readonly invalidCursor: boolean;
} {
  const invalidCursor = isInvalidCursorError(cause);
  if (typeof cause === "object" && cause !== null) {
    if (
      "message" in cause &&
      typeof cause.message === "string" &&
      cause.message.trim().length > 0
    ) {
      return { message: cause.message.trim(), invalidCursor };
    }
    if ("error" in cause) {
      return extractQueryErrorMessage(cause.error);
    }
  }
  return { message: "Unable to load files right now.", invalidCursor };
}

function omitRecordKey<V>(
  record: Readonly<Record<string, V>>,
  keyToRemove: string,
): Record<string, V> {
  const next: Record<string, V> = {};
  for (const [k, v] of Object.entries(record)) {
    if (k !== keyToRemove) {
      next[k] = v;
    }
  }
  return next;
}

/**
 * Unprovided `FilesWorkspace` TEA component (`ADR-0009`, `ADR-0010`) exported for
 * `Story.explore` / `Story.check` state-space verification and unit tests.
 */
export const FilesWorkspaceNoDeps = Html.component({
  name: "FilesWorkspace",
  props: FilesWorkspaceProps,
  model: FilesWorkspaceModel,
  message: FilesWorkspaceMessage,
  reads: { session: SessionProvider },
  queries: {
    files: {
      query: FilesListQuery,
      args: ({ props }) => resolveEffectiveQueryParams(props.route, props.canReadAll === true).args,
      onChange: (result) =>
        AsyncResult.matchWithError(result, {
          onInitial: () => undefined,
          onError: (error) => {
            const info = extractQueryErrorMessage(error);
            return FilesWorkspaceMessage.FailedFilesList(info);
          },
          onDefect: (defect) => {
            const info = extractQueryErrorMessage(defect);
            return FilesWorkspaceMessage.FailedFilesList(info);
          },
          onSuccess: ({ value }) => FilesWorkspaceMessage.SyncedFilesList({ page: value }),
        }),
    },
  },
}).make({
  init: () => ({
    strategy: "auto",
    uploadQueue: [],
    nextUploadSeq: 1,
    validationAlert: Option.none(),
    confirmDeleteFile: Option.none(),
    deletingIds: [],
    downloadingById: {},
    cursorHistory: [],
    cachedPage: null,
    queryError: Option.none(),
    retryingQuery: false,
  }),
  subscriptions: () => [
    Subscription.make("files/upload-registry-cleanup", [], () =>
      Stream.unwrap(
        Effect.gen(function* () {
          const registry = yield* UploadFileRegistry;
          yield* Effect.addFinalizer(() => registry.clear());
          return Stream.never;
        }),
      ),
    ),
  ],
  update: {
    SyncedFilesList: ($, { page }) =>
      $.evolve({
        cachedPage: page,
        queryError: Option.none(),
        retryingQuery: false,
      }),
    FailedFilesList: ($, { message, invalidCursor }) => {
      if (invalidCursor && $.props.route.search.cursor !== undefined) {
        return $.evolve({
          cursorHistory: [],
          queryError: Option.none(),
          retryingQuery: false,
        }).run(
          Router.patchSearch(AppRoute, $.props.route, { cursor: undefined }).pipe(Command.asNoop),
        );
      }
      return $.evolve({
        queryError: Option.some(message),
        retryingQuery: false,
      });
    },
    ClickedRetryList: ($) => {
      if ($.model.retryingQuery) {
        return $.model;
      }
      return $.evolve({ retryingQuery: true }).run(RetryFilesListCommand.make());
    },
    ClickedRefreshList: ($) => $.run(RetryFilesListCommand.make()),
    SelectedStrategy: ($, { strategy }) =>
      $.evolve({
        strategy,
        validationAlert: Option.none(),
      }),
    PickedFiles: ($, { files }) => {
      if (files.length === 0) {
        return $.model;
      }

      let seq = $.model.nextUploadSeq;
      const newItems: Array<UploadQueueItem> = [];
      const uploadCommands: Array<
        Command.Mapped<
          Command.Issued<
            typeof UploadFileEventSchema.Type,
            UploadFileCommand,
            typeof UploadFileEventSchema.Type,
            "Stream"
          >,
          FilesWorkspaceMessage
        >
      > = [];
      const evictCommands: Array<
        Command.Issued<Component.Noop, EvictUploadFileCommand, Component.Noop, "Effect">
      > = [];
      let acceptedCount = 0;
      let rejectedCount = 0;

      for (const file of files) {
        const uploadId = `upload-${seq}`;
        seq += 1;
        const validation = validateUploadFile(file, $.model.strategy);

        if (!validation.ok) {
          rejectedCount += 1;
          newItems.push({
            uploadId,
            attempt: 1,
            name: file.name,
            mimeType: file.type || "unknown",
            sizeBytes: file.size,
            strategy: $.model.strategy,
            resolvedStrategy: validation.resolvedStrategy,
            status: "failed",
            stage: validation.resolvedStrategy === "presigned" ? "presigning" : "uploading",
            progress: 0,
            loadedBytes: 0,
            totalBytes: file.size,
            pendingFileId: Option.none(),
            error: Option.some(validation.message),
            uploadedFile: Option.none(),
            canRetry: false,
          });
          evictCommands.push(EvictUploadFileCommand.make({ uploadId: file.registryKey }));
          continue;
        }

        acceptedCount += 1;
        newItems.push({
          uploadId,
          attempt: 1,
          name: file.name,
          mimeType: validation.mimeType,
          sizeBytes: file.size,
          strategy: $.model.strategy,
          resolvedStrategy: validation.resolvedStrategy,
          status: "queued",
          stage: validation.resolvedStrategy === "presigned" ? "presigning" : "uploading",
          progress: 0,
          loadedBytes: 0,
          totalBytes: file.size,
          pendingFileId: Option.none(),
          error: Option.none(),
          uploadedFile: Option.none(),
          canRetry: true,
        });

        uploadCommands.push(
          UploadFileCommand.make({
            uploadId,
            attempt: 1,
            name: file.name,
            mimeType: validation.mimeType,
            sizeBytes: file.size,
            resolvedStrategy: validation.resolvedStrategy,
            registryKey: file.registryKey,
          }).pipe(Command.map((event) => FilesWorkspaceMessage.ReceivedUploadEvent({ event }))),
        );
      }

      const nextAlert =
        rejectedCount > 0
          ? Option.some(summarizeBatchRejectionAlert(rejectedCount, acceptedCount))
          : Option.none();

      const step = $.evolve({
        nextUploadSeq: seq,
        uploadQueue: (prev) => [...newItems, ...prev],
        validationAlert: nextAlert,
      });

      if (evictCommands.length > 0 && uploadCommands.length > 0) {
        return step.run(...evictCommands, ...uploadCommands);
      }
      if (uploadCommands.length > 0) {
        return step.run(...uploadCommands);
      }
      if (evictCommands.length > 0) {
        return step.run(...evictCommands);
      }
      return step;
    },
    RejectedFiles: ($, { files, reason }) => {
      if (files.length === 0) {
        return $.model;
      }

      let seq = $.model.nextUploadSeq;
      const rejectedItems: Array<UploadQueueItem> = [];
      for (const file of files) {
        const uploadId = `upload-${seq}`;
        seq += 1;
        const resolvedStrategy = resolveUploadStrategy(file.size, $.model.strategy);
        rejectedItems.push({
          uploadId,
          attempt: 1,
          name: file.name,
          mimeType: file.type || "unknown",
          sizeBytes: file.size,
          strategy: $.model.strategy,
          resolvedStrategy,
          status: "failed",
          stage: resolvedStrategy === "presigned" ? "presigning" : "uploading",
          progress: 0,
          loadedBytes: 0,
          totalBytes: file.size,
          pendingFileId: Option.none(),
          error: Option.some(describeFileDropRejection(reason, $.model.strategy, file.size)),
          uploadedFile: Option.none(),
          canRetry: false,
        });
      }

      const activeCount = $.model.uploadQueue.filter(
        (item) => item.status === "queued" || item.status === "uploading",
      ).length;

      return $.evolve({
        nextUploadSeq: seq,
        uploadQueue: (prev) => [...rejectedItems, ...prev],
        validationAlert: Option.some(
          summarizeBatchRejectionAlert(rejectedItems.length, activeCount),
        ),
      });
    },
    DismissedValidationAlert: ($) => $.evolve({ validationAlert: Option.none() }),
    ReceivedUploadEvent: ($, { event }) =>
      $.evolve({
        uploadQueue: (prev) => applyUploadFileEvent(prev, event),
      }),
    ClickedCancelUpload: ($, { uploadId }) => {
      const target = $.model.uploadQueue.find((item) => item.uploadId === uploadId);
      if (target === undefined || (target.status !== "queued" && target.status !== "uploading")) {
        return $.model;
      }
      return $.evolve({
        uploadQueue: (prev) => markUploadCanceled(prev, uploadId),
      }).run(Command.interrupt(UploadFileCommand, { uploadId }));
    },
    ClickedRetryUpload: ($, { uploadId }) => {
      const { nextQueue, retried } = prepareUploadRetry($.model.uploadQueue, uploadId);
      if (Option.isNone(retried)) {
        return $.model;
      }
      const { item, resumeCompleting, pendingFileId } = retried.value;
      return $.evolve({
        uploadQueue: nextQueue,
      }).run(
        UploadFileCommand.make({
          uploadId: item.uploadId,
          attempt: item.attempt,
          name: item.name,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
          resolvedStrategy: item.resolvedStrategy,
          ...(resumeCompleting && pendingFileId !== undefined
            ? { resumeStage: "completing" as const, pendingFileId }
            : {}),
        }).pipe(Command.map((event) => FilesWorkspaceMessage.ReceivedUploadEvent({ event }))),
      );
    },
    ClickedDismissUpload: ($, { uploadId }) => {
      const target = $.model.uploadQueue.find((item) => item.uploadId === uploadId);
      if (target === undefined || target.status === "queued" || target.status === "uploading") {
        return $.model;
      }
      return $.evolve({
        uploadQueue: (prev) => dismissUploadItem(prev, uploadId),
      }).run(EvictUploadFileCommand.make({ uploadId }));
    },
    ClickedClearFinishedUploads: ($) => {
      const { nextQueue, removedIds } = clearFinishedUploads($.model.uploadQueue);
      if (removedIds.length === 0) {
        return $.model;
      }
      return $.evolve({ uploadQueue: nextQueue }).run(
        ...removedIds.map((uploadId) => EvictUploadFileCommand.make({ uploadId })),
      );
    },
    ClickedDownloadDirect: ($, { file }) => {
      if (file.id in $.model.downloadingById || $.model.deletingIds.includes(file.id)) {
        return $.model;
      }
      return $.evolve({
        downloadingById: (prev) => ({ ...prev, [file.id]: "direct" as const }),
      }).run(
        DownloadDirectCommand.make({
          fileId: file.id,
          originalName: file.originalName,
          mimeType: file.mimeType,
        }).pipe(
          Command.match({
            onSuccess: () => FilesWorkspaceMessage.SettledDownload({ fileId: file.id }),
            onFailure: () => FilesWorkspaceMessage.SettledDownload({ fileId: file.id }),
          }),
        ),
      );
    },
    ClickedDownloadPresigned: ($, { file }) => {
      if (file.id in $.model.downloadingById || $.model.deletingIds.includes(file.id)) {
        return $.model;
      }
      return $.evolve({
        downloadingById: (prev) => ({ ...prev, [file.id]: "presigned" as const }),
      }).run(
        DownloadPresignedCommand.make({
          fileId: file.id,
          originalName: file.originalName,
        }).pipe(
          Command.match({
            onSuccess: () => FilesWorkspaceMessage.SettledDownload({ fileId: file.id }),
            onFailure: () => FilesWorkspaceMessage.SettledDownload({ fileId: file.id }),
          }),
        ),
      );
    },
    SettledDownload: ($, { fileId }) =>
      $.evolve({
        downloadingById: (prev) => omitRecordKey(prev, fileId),
      }),
    RequestedDeleteFile: ($, { file }) => {
      if ($.model.deletingIds.includes(file.id)) {
        return $.model;
      }
      return $.evolve({
        confirmDeleteFile: Option.some(file),
      });
    },
    ClosedDeleteDialog: ($) =>
      $.evolve({
        confirmDeleteFile: Option.none(),
      }),
    ConfirmedDeleteFile: ($) => {
      if (Option.isNone($.model.confirmDeleteFile)) {
        return $.model;
      }
      const target = $.model.confirmDeleteFile.value;
      if ($.model.deletingIds.includes(target.id)) {
        return $.evolve({ confirmDeleteFile: Option.none() });
      }
      return $.evolve({
        confirmDeleteFile: Option.none(),
        deletingIds: (prev) => [...prev, target.id],
      }).run(
        DeleteFileCommand.make({
          fileId: target.id,
          originalName: target.originalName,
        }).pipe(
          Command.match({
            onSuccess: () => FilesWorkspaceMessage.SettledDeleteFile({ fileId: target.id }),
            onFailure: () => FilesWorkspaceMessage.SettledDeleteFile({ fileId: target.id }),
          }),
        ),
      );
    },
    SettledDeleteFile: ($, { fileId }) =>
      $.evolve({
        deletingIds: (prev) => prev.filter((id) => id !== fileId),
      }),
    SelectedScope: ($, { scope }) => {
      const clamped = clampResourceScope($.reads.session.user, "file", scope);
      return $.evolve({
        cursorHistory: [],
        queryError: Option.none(),
      }).run(
        Router.patchSearch(AppRoute, $.props.route, {
          scope: clamped,
          cursor: undefined,
          ...(clamped === "own" ? { userId: undefined } : {}),
        }).pipe(Command.asNoop),
      );
    },
    SelectedUserFilter: ($, { userId }) => {
      if (!canReadAny($.reads.session.user, "file")) {
        return $.model;
      }
      return $.evolve({
        cursorHistory: [],
        queryError: Option.none(),
      }).run(
        Router.patchSearch(AppRoute, $.props.route, {
          scope: "all",
          userId,
          cursor: undefined,
        }).pipe(Command.asNoop),
      );
    },
    ClearedUserFilter: ($) =>
      $.evolve({
        cursorHistory: [],
        queryError: Option.none(),
      }).run(
        Router.patchSearch(AppRoute, $.props.route, {
          userId: undefined,
          cursor: undefined,
        }).pipe(Command.asNoop),
      ),
    ClickedNextPage: ($, { nextCursor }) => {
      const currentCursor = $.props.route.search.cursor ?? null;
      return $.evolve({
        cursorHistory: (prev) => [...prev, currentCursor],
      }).run(
        Router.patchSearch(AppRoute, $.props.route, { cursor: nextCursor }).pipe(Command.asNoop),
      );
    },
    ClickedPreviousPage: ($) => {
      if ($.model.cursorHistory.length === 0) {
        return $.model;
      }
      const prevCursor = $.model.cursorHistory[$.model.cursorHistory.length - 1];
      const nextHistory = $.model.cursorHistory.slice(0, -1);
      return $.evolve({
        cursorHistory: nextHistory,
      }).run(
        Router.patchSearch(AppRoute, $.props.route, {
          cursor: prevCursor ?? undefined,
        }).pipe(Command.asNoop),
      );
    },
    ClickedFirstPage: ($) =>
      $.evolve({
        cursorHistory: [],
      }).run(
        Router.patchSearch(AppRoute, $.props.route, { cursor: undefined }).pipe(Command.asNoop),
      ),
  },
  view: (h, model) => {
    const user = h.reads.session.user;
    const canReadAllFiles =
      h.props.canReadAll !== undefined ? h.props.canReadAll : canReadAny(user, "file");
    const { scope: effectiveScope, userId: activeUserId } = resolveEffectiveQueryParams(
      h.props.route,
      canReadAllFiles,
    );
    const queryResult = h.queries.files;
    const isInitialLoading = AsyncResult.isInitial(queryResult);
    const isRefreshing = queryResult.waiting;
    const latestPage = AsyncResult.isSuccess(queryResult) ? queryResult.value : model.cachedPage;
    const deleteTarget = Option.getOrUndefined(model.confirmDeleteFile);
    const isConfirmingDelete = deleteTarget !== undefined;
    const isDeletingTarget =
      deleteTarget !== undefined && model.deletingIds.includes(deleteTarget.id);

    return h.div.class("space-y-8").children(
      h.section.class(cardClass("rounded-3xl")).children(
        h.div
          .class(cardHeaderClass("space-y-2"))
          .children(
            h.h1
              .class(cardTitleClass("text-headline-lg text-balance"))
              .children("Files & Object Storage"),
            h.p
              .class(cardDescriptionClass("max-w-2xl text-pretty"))
              .children(
                "Upload files via direct multipart API or three-step presigned storage with live progress, concurrency throttling, cancellation, and paired downloads.",
              ),
          ),
        h.div.class(cardContentClass("space-y-5")).children(
          StrategySwitcher(h, {
            strategy: model.strategy,
            onSelect: (strategy) => FilesWorkspaceMessage.SelectedStrategy({ strategy }),
          }),
          FileDropzone(h, {
            strategy: model.strategy,
            validationAlert: model.validationAlert,
            onPicked: (files) => FilesWorkspaceMessage.PickedFiles({ files }),
            onRejected: (files, reason) => FilesWorkspaceMessage.RejectedFiles({ files, reason }),
            onDismissAlert: FilesWorkspaceMessage.DismissedValidationAlert(),
          }),
          UploadProgressList(h, {
            items: model.uploadQueue,
            onCancel: (uploadId) => FilesWorkspaceMessage.ClickedCancelUpload({ uploadId }),
            onRetry: (uploadId) => FilesWorkspaceMessage.ClickedRetryUpload({ uploadId }),
            onDismiss: (uploadId) => FilesWorkspaceMessage.ClickedDismissUpload({ uploadId }),
            onClearFinished: FilesWorkspaceMessage.ClickedClearFinishedUploads(),
          }),
        ),
      ),
      FileList(h, {
        currentUser: user,
        effectiveScope,
        activeUserId,
        activeCursor: h.props.route.search.cursor,
        hasPreviousHistory: model.cursorHistory.length > 0,
        isInitialLoading,
        isRefreshing,
        queryError: model.queryError,
        retryingQuery: model.retryingQuery,
        page: latestPage,
        deletingIds: model.deletingIds,
        downloadingById: model.downloadingById,
        onChangeScope: (scope) => FilesWorkspaceMessage.SelectedScope({ scope }),
        onFilterUser: (userId) => FilesWorkspaceMessage.SelectedUserFilter({ userId }),
        onClearUserFilter: FilesWorkspaceMessage.ClearedUserFilter(),
        onRetryQuery: FilesWorkspaceMessage.ClickedRetryList(),
        onRefresh: FilesWorkspaceMessage.ClickedRefreshList(),
        onDownloadDirect: (file) => FilesWorkspaceMessage.ClickedDownloadDirect({ file }),
        onDownloadPresigned: (file) => FilesWorkspaceMessage.ClickedDownloadPresigned({ file }),
        onRequestDelete: (file) => FilesWorkspaceMessage.RequestedDeleteFile({ file }),
        onNextPage: (nextCursor) => FilesWorkspaceMessage.ClickedNextPage({ nextCursor }),
        onPreviousPage: FilesWorkspaceMessage.ClickedPreviousPage(),
        onFirstPage: FilesWorkspaceMessage.ClickedFirstPage(),
      }),
      AlertDialog(h, {
        key: "confirm-delete-file-dialog",
        props: { open: isConfirmingDelete },
        onEmit: {
          RequestedOpen: () => undefined,
          RequestedClose: () => FilesWorkspaceMessage.ClosedDeleteDialog(),
          Settled: () => undefined,
        },
        view: (alertDialog) =>
          h.div.class("contents").children(
            alertDialog.portal(h.div.class(alertDialogPortalClass()))?.children(
              alertDialog.backdrop(h.div.class(alertDialogBackdropClass())),
              alertDialog.viewport(h.div.class(alertDialogViewportClass())).children(
                alertDialog
                  .popup(
                    h.div.attr("data-testid", "delete-file-dialog").class(alertDialogPopupClass()),
                  )
                  .children(
                    alertDialog
                      .title(h.h2.class(alertDialogTitleClass()))
                      .children("Delete file permanently?"),
                    alertDialog
                      .description(h.p.class(alertDialogDescriptionClass()))
                      .children(
                        deleteTarget !== undefined
                          ? `This permanently deletes “${deleteTarget.originalName}” from object storage and cannot be undone.`
                          : "This permanently deletes the file from object storage and cannot be undone.",
                      ),
                    h.div.class(alertDialogFooterClass()).children(
                      Button(h, {
                        element: alertDialog.initialFocus(alertDialog.close(h.button)),
                        variant: "outline",
                        size: "default",
                      }).children("Cancel"),
                      Button(h, {
                        props: {
                          type: "button",
                          disabled: isDeletingTarget,
                          focusableWhenDisabled: true,
                        },
                        onPress: FilesWorkspaceMessage.ConfirmedDeleteFile(),
                        variant: "destructive",
                        size: "default",
                      })
                        .attr("data-testid", "confirm-delete-file-button")
                        .children(
                          isDeletingTarget
                            ? Spinner(h, { className: "size-4" })
                            : Icon(h, Trash2, { className: "size-4" }),
                          isDeletingTarget ? "Deleting…" : "Delete File",
                        ),
                    ),
                  ),
              ),
            ),
          ),
      }),
    );
  },
});

export const FilesWorkspace = Component.provide(FilesWorkspaceNoDeps, FilesLayer);
