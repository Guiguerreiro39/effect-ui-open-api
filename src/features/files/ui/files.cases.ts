import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as Case from "@effect/ui/testing/Case";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { FileRecord } from "#features/files/api/files";
import { FilesRoute, FilesWorkspace } from "#features/files/ui/files-workspace";
import { canReadAny } from "#shared/auth/rbac";
import { SessionProvider, SessionProviderLayer } from "#shared/auth/session-provider";
import { AppRoute } from "#shared/routing/routes";
import { ThemeProvider, ThemeProviderLayer } from "#shared/ui/theme-provider";
import { AppToastProvider } from "#shared/ui/toast";
import { TooltipProvider } from "#shared/ui/tooltip";
import { makeAppServicesLayer } from "#test/fakes/app-layer";
import { jsonResponse } from "#test/fakes/http";

export const SAMPLE_USER_FILE: FileRecord = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "user_ada_1",
  originalName: "architecture-spec.pdf",
  mimeType: "application/pdf",
  sizeBytes: 2_450_000,
  checksumSha256: null,
  status: "ready",
  expiresAt: null,
  createdAt: "2026-01-15T10:30:00.000Z",
  updatedAt: "2026-01-15T10:30:00.000Z",
};

export const SAMPLE_ADMIN_FILE: FileRecord = {
  id: "22222222-2222-4222-8222-222222222222",
  userId: "user_grace_admin",
  originalName: "release-metrics.csv",
  mimeType: "text/csv",
  sizeBytes: 18_432,
  checksumSha256: null,
  status: "ready",
  expiresAt: null,
  createdAt: "2026-01-16T14:15:00.000Z",
  updatedAt: "2026-01-16T14:15:00.000Z",
};

export const SAMPLE_PENDING_FILE: FileRecord = {
  id: "33333333-3333-4333-8333-333333333333",
  userId: "user_bob_collaborator",
  originalName: "raw-capture.png",
  mimeType: "image/png",
  sizeBytes: 14_500_000,
  checksumSha256: null,
  status: "pending",
  expiresAt: "2026-01-17T14:15:00.000Z",
  createdAt: "2026-01-16T16:45:00.000Z",
  updatedAt: "2026-01-16T16:45:00.000Z",
};

const FilesWorkspaceCaseInner = Html.component({
  name: "FilesWorkspaceCaseInner",
  props: Schema.Struct({
    route: FilesRoute,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { session: SessionProvider },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    h.div.class("mx-auto max-w-6xl p-6").children(
      FilesWorkspace(h, {
        props: {
          route: h.props.route,
          canReadAll: canReadAny(h.reads.session.user, "file"),
        },
      }),
    ),
});

const FilesWorkspaceHarness = Component.provide(
  Html.component({
    name: "FilesWorkspaceCaseHarness",
    props: Schema.Struct({
      route: FilesRoute,
    }),
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      ThemeProvider(h, {
        view: () =>
          AppToastProvider(h, {
            children: TooltipProvider(h, {
              view: () =>
                SessionProvider(h, {
                  view: () => FilesWorkspaceCaseInner(h, { props: { route: h.props.route } }),
                }),
            }),
          }),
      }),
  }),
  Layer.mergeAll(ThemeProviderLayer, SessionProviderLayer),
);

const FilesWorkspaceDirectStateHost = Component.provide(
  Html.component({
    name: "FilesWorkspaceStateCaseHost",
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      ThemeProvider(h, {
        view: () =>
          AppToastProvider(h, {
            children: TooltipProvider(h, {
              view: () =>
                SessionProvider(h, {
                  view: () =>
                    h.div.class("mx-auto max-w-6xl p-6").children(
                      FilesWorkspace(h, {
                        props: {
                          route: AppRoute.Files({ search: {} }),
                          canReadAll: false,
                        },
                      }),
                    ),
                }),
            }),
          }),
      }),
  }),
  Layer.mergeAll(ThemeProviderLayer, SessionProviderLayer),
);

export const FilesWorkspaceCases = Case.make(FilesWorkspaceHarness, {
  empty: {
    props: { route: AppRoute.Files({ search: {} }) },
    layer: makeAppServicesLayer({
      url: "/files",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/files": () =>
          jsonResponse({ data: [], meta: { nextCursor: null, hasMore: false } }),
      },
    }),
  },
  populatedUser: {
    props: { route: AppRoute.Files({ search: {} }) },
    layer: makeAppServicesLayer({
      url: "/files",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/files": () =>
          jsonResponse({
            data: [SAMPLE_USER_FILE],
            meta: { nextCursor: null, hasMore: false },
          }),
      },
    }),
  },
  adminAllScope: {
    props: { route: AppRoute.Files({ search: { scope: "all" } }) },
    layer: makeAppServicesLayer({
      url: "/files?scope=all",
      auth: "admin",
      httpRoutes: {
        "GET /api/v1/files": () =>
          jsonResponse({
            data: [SAMPLE_ADMIN_FILE, SAMPLE_USER_FILE, SAMPLE_PENDING_FILE],
            meta: { nextCursor: "cursor-page-2", hasMore: true },
          }),
      },
    }),
  },
  queryError: {
    props: { route: AppRoute.Files({ search: {} }) },
    layer: makeAppServicesLayer({
      url: "/files",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/files": () =>
          jsonResponse(
            {
              error: {
                code: "SERVICE_UNAVAILABLE",
                message: "Object storage metadata index temporarily unavailable",
                requestId: "req-case-files-503",
              },
            },
            { status: 503 },
          ),
      },
    }),
  },
});

export const FilesWorkspaceQueueCases = Case.make(FilesWorkspace, {
  mixedQueueStates: {
    props: {
      route: AppRoute.Files({ search: {} }),
      canReadAll: false,
    },
    model: {
      strategy: "auto",
      nextUploadSeq: 6,
      validationAlert: Option.some(
        "1 file was rejected and cannot be uploaded; 2 valid files are uploading now.",
      ),
      confirmDeleteFile: Option.none(),
      deletingIds: [],
      downloadingById: {},
      cursorHistory: [],
      cachedPage: {
        data: [SAMPLE_USER_FILE],
        meta: { nextCursor: null, hasMore: false },
      },
      queryError: Option.none(),
      retryingQuery: false,
      uploadQueue: [
        {
          uploadId: "upload-1",
          attempt: 1,
          name: "dataset-24mb.csv",
          mimeType: "text/csv",
          sizeBytes: 24 * 1024 * 1024,
          strategy: "auto",
          resolvedStrategy: "presigned",
          status: "uploading",
          stage: "uploading",
          progress: 62,
          loadedBytes: 15_000_000,
          totalBytes: 24 * 1024 * 1024,
          pendingFileId: Option.some("44444444-4444-4444-8444-444444444444"),
          error: Option.none(),
          uploadedFile: Option.none(),
          canRetry: true,
        },
        {
          uploadId: "upload-2",
          attempt: 1,
          name: "summary.txt",
          mimeType: "text/plain",
          sizeBytes: 2048,
          strategy: "auto",
          resolvedStrategy: "direct",
          status: "completed",
          stage: "completing",
          progress: 100,
          loadedBytes: 2048,
          totalBytes: 2048,
          pendingFileId: Option.none(),
          error: Option.none(),
          uploadedFile: Option.some(SAMPLE_USER_FILE),
          canRetry: false,
        },
        {
          uploadId: "upload-3",
          attempt: 1,
          name: "banner.png",
          mimeType: "image/png",
          sizeBytes: 512_000,
          strategy: "auto",
          resolvedStrategy: "direct",
          status: "canceled",
          stage: "uploading",
          progress: 35,
          loadedBytes: 179_200,
          totalBytes: 512_000,
          pendingFileId: Option.none(),
          error: Option.none(),
          uploadedFile: Option.none(),
          canRetry: true,
        },
        {
          uploadId: "upload-4",
          attempt: 1,
          name: "empty.txt",
          mimeType: "text/plain",
          sizeBytes: 0,
          strategy: "auto",
          resolvedStrategy: "direct",
          status: "failed",
          stage: "uploading",
          progress: 0,
          loadedBytes: 0,
          totalBytes: 0,
          pendingFileId: Option.none(),
          error: Option.some(
            "Empty (0-byte) files cannot be uploaded. Choose a file with content.",
          ),
          uploadedFile: Option.none(),
          canRetry: false,
        },
      ],
    },
    layer: makeAppServicesLayer({
      url: "/files",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/files": () =>
          jsonResponse({
            data: [SAMPLE_USER_FILE],
            meta: { nextCursor: null, hasMore: false },
          }),
      },
    }),
  },
});

export { FilesWorkspaceDirectStateHost };
