import type * as Html from "@effect/ui/html/Html";
import * as Option from "effect/Option";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  RefreshCw,
  Trash2,
  User,
  X,
} from "lucide";
import type { FileRecord, FilesListResponse } from "#features/files/api/files";
import { isShortOwnerId } from "#features/files/model/queue";
import { formatFileSize } from "#features/files/model/upload-rules";
import { getNextCursorParam } from "#shared/api/errors";
import type { RbacUser, ResourceScope } from "#shared/auth/rbac";
import { cn } from "#shared/lib/cn";
import { formatUtcDateTime } from "#shared/lib/date";
import { Alert } from "#shared/ui/alert";
import { badgeClass } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { Can, type CanSessionSource } from "#shared/ui/can";
import { Icon } from "#shared/ui/icon";
import { Skeleton } from "#shared/ui/skeleton";
import { Spinner } from "#shared/ui/spinner";
import {
  tableBodyClass,
  tableCellClass,
  tableClass,
  tableContainerClass,
  tableHeadClass,
  tableHeaderClass,
  tableRowClass,
} from "#shared/ui/table";

export interface FileListOptions<Msg> {
  readonly currentUser: RbacUser | null;
  readonly effectiveScope: ResourceScope;
  readonly activeUserId: string | undefined;
  readonly activeCursor: string | undefined;
  readonly hasPreviousHistory: boolean;
  readonly isInitialLoading: boolean;
  readonly isRefreshing: boolean;
  readonly queryError: Option.Option<string>;
  readonly retryingQuery: boolean;
  readonly page: FilesListResponse | null;
  readonly deletingIds: ReadonlyArray<string>;
  readonly downloadingById: Readonly<Record<string, "direct" | "presigned">>;
  readonly onChangeScope: (scope: ResourceScope) => Msg;
  readonly onFilterUser: (userId: string) => Msg;
  readonly onClearUserFilter: Msg;
  readonly onRetryQuery: Msg;
  readonly onRefresh: Msg;
  readonly onDownloadDirect: (file: FileRecord) => Msg;
  readonly onDownloadPresigned: (file: FileRecord) => Msg;
  readonly onRequestDelete: (file: FileRecord) => Msg;
  readonly onNextPage: (nextCursor: string) => Msg;
  readonly onPreviousPage: Msg;
  readonly onFirstPage: Msg;
}

/**
 * Stateless files table, RBAC `Resource Scope` toolbar, owner drill-down chip,
 * paired download controls with inline spinners, and cursor pagination (`ADR-0009`, `ADR-0010`).
 */
export function FileList<Msg>(h: Html.H<Msg> & CanSessionSource, options: FileListOptions<Msg>) {
  const files = options.page?.data ?? [];
  const nextCursor = options.page !== null ? getNextCursorParam(options.page) : undefined;
  const showOwnerColumn = options.effectiveScope === "all";
  const canGoBack = options.hasPreviousHistory || options.activeCursor !== undefined;

  return h.section
    .attr("aria-label", "Stored files")
    .class("space-y-4")
    .children(
      h.div.class("flex flex-wrap items-center justify-between gap-3").children(
        h.div.class("flex flex-wrap items-center gap-2.5").children(
          h.h2.class("text-headline-sm text-foreground font-display").children("Uploaded Files"),
          Can(h, {
            permission: { file: ["read:any"] },
            children: () =>
              h.div
                .attr("role", "group")
                .attr("aria-label", "Resource scope")
                .class(
                  "inline-flex items-center gap-1 rounded-xl bg-surface-container p-1 border border-outline-variant/40",
                )
                .children(
                  h.button
                    .attr("type", "button")
                    .attr("aria-pressed", options.effectiveScope === "own" ? "true" : "false")
                    .attr("data-testid", "files-scope-own")
                    .on("click", options.onChangeScope("own"))
                    .class(
                      cn(
                        "rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
                        options.effectiveScope === "own"
                          ? "bg-surface-container-lowest text-foreground shadow-xs"
                          : "text-on-surface-variant hover:text-foreground",
                      ),
                    )
                    .children("My Files"),
                  h.button
                    .attr("type", "button")
                    .attr("aria-pressed", options.effectiveScope === "all" ? "true" : "false")
                    .attr("data-testid", "files-scope-all")
                    .on("click", options.onChangeScope("all"))
                    .class(
                      cn(
                        "rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
                        options.effectiveScope === "all"
                          ? "bg-surface-container-lowest text-foreground shadow-xs"
                          : "text-on-surface-variant hover:text-foreground",
                      ),
                    )
                    .children("All Workspaces"),
                ),
          }),
          options.activeUserId !== undefined
            ? h.span
                .attr("data-testid", "files-user-filter-chip")
                .class(
                  "inline-flex items-center gap-1.5 rounded-full bg-surface-container-high px-3 py-1 text-xs font-semibold text-foreground border border-outline-variant/50",
                )
                .children(
                  Icon(h, User, { className: "size-3 text-on-surface-variant" }),
                  `Filtered by user: ${isShortOwnerId(options.activeUserId)}`,
                  h.button
                    .attr("type", "button")
                    .attr("aria-label", "Clear user filter")
                    .attr("data-testid", "files-clear-user-filter")
                    .on("click", options.onClearUserFilter)
                    .class(
                      "inline-flex size-4 items-center justify-center rounded-full hover:bg-surface-container-highest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                    )
                    .children(Icon(h, X, { className: "size-3" })),
                )
            : undefined,
        ),
        Button(h, {
          props: {
            type: "button",
            disabled: options.isRefreshing,
            focusableWhenDisabled: true,
          },
          onPress: options.onRefresh,
          variant: "outline",
          size: "sm",
        }).children(
          options.isRefreshing
            ? Spinner(h, { className: "size-3.5" })
            : Icon(h, RefreshCw, { className: "size-3.5" }),
          options.isRefreshing ? "Refreshing…" : "Refresh",
        ),
      ),
      Option.isSome(options.queryError)
        ? Alert(h, {
            variant: "destructive",
            role: "alert",
            title: "Could not load files",
            children: h.div
              .class("flex flex-wrap items-center justify-between gap-3 pt-0.5")
              .children(
                h.span
                  .attr("data-testid", "files-query-error")
                  .class("min-w-0 flex-1")
                  .children(options.queryError.value),
                Button(h, {
                  props: {
                    type: "button",
                    disabled: options.retryingQuery,
                    focusableWhenDisabled: true,
                  },
                  onPress: options.onRetryQuery,
                  variant: "outline",
                  size: "sm",
                  className: "shrink-0",
                }).children(
                  options.retryingQuery
                    ? Spinner(h, { className: "size-3.5" })
                    : Icon(h, RefreshCw, { className: "size-3.5" }),
                  options.retryingQuery ? "Retrying…" : "Retry",
                ),
              ),
          })
        : undefined,
      options.isInitialLoading && options.page === null
        ? h.div
            .attr("aria-label", "Loading files")
            .attr("data-testid", "files-skeleton")
            .class(
              "rounded-2xl border border-outline-variant/40 bg-card p-5 shadow-tactile space-y-3",
            )
            .children(
              Skeleton(h, "h-9 w-full"),
              Skeleton(h, "h-12 w-full"),
              Skeleton(h, "h-12 w-full"),
              Skeleton(h, "h-12 w-3/4"),
            )
        : files.length === 0
          ? h.div
              .attr("data-testid", "files-empty-state")
              .class(
                "flex flex-col items-center justify-center gap-3 rounded-2xl border border-outline-variant/40 bg-card px-6 py-12 text-center shadow-tactile",
              )
              .children(
                h.span
                  .class(
                    "inline-flex size-12 items-center justify-center rounded-2xl bg-surface-container text-on-surface-variant",
                  )
                  .children(Icon(h, FileText, { className: "size-6" })),
                h.div
                  .class("space-y-1 max-w-sm")
                  .children(
                    h.h3
                      .class("text-title-md text-foreground font-display")
                      .children(
                        options.activeUserId !== undefined
                          ? "No files for this user"
                          : "No files uploaded yet",
                      ),
                    h.p
                      .class("text-body-sm text-on-surface-variant text-pretty")
                      .children(
                        options.activeUserId !== undefined
                          ? "Clear the user filter to view files across all workspaces."
                          : "Drop files above to upload via direct multipart or three-step presigned storage.",
                      ),
                  ),
              )
          : h.div.class(tableContainerClass()).children(
              h.table.class(tableClass()).children(
                h.thead
                  .class(tableHeaderClass())
                  .children(
                    h.tr.children(
                      h.th.attr("scope", "col").class(tableHeadClass()).children("File"),
                      h.th.attr("scope", "col").class(tableHeadClass()).children("Size"),
                      h.th.attr("scope", "col").class(tableHeadClass()).children("Status"),
                      showOwnerColumn
                        ? h.th.attr("scope", "col").class(tableHeadClass()).children("Owner")
                        : undefined,
                      h.th.attr("scope", "col").class(tableHeadClass()).children("Uploaded (UTC)"),
                      h.th
                        .attr("scope", "col")
                        .class(tableHeadClass("text-right"))
                        .children("Actions"),
                    ),
                  ),
                h.tbody.class(tableBodyClass()).children(
                  ...files.map((file) => {
                    const activeDownload = options.downloadingById[file.id];
                    const isDownloadingDirect = activeDownload === "direct";
                    const isDownloadingPresigned = activeDownload === "presigned";
                    const isDeleting = options.deletingIds.includes(file.id);
                    const isOwnFile =
                      options.currentUser !== null && file.userId === options.currentUser.id;

                    return h.tr
                      .key(file.id)
                      .attr("data-testid", `file-row-${file.id}`)
                      .class(tableRowClass())
                      .children(
                        h.td
                          .class(tableCellClass("max-w-[18rem]"))
                          .children(
                            h.div
                              .class("min-w-0 space-y-0.5")
                              .children(
                                h.p
                                  .class("truncate font-semibold text-foreground")
                                  .children(file.originalName),
                                h.p
                                  .class("truncate text-xs font-mono text-on-surface-variant")
                                  .children(file.mimeType),
                              ),
                          ),
                        h.td
                          .class(tableCellClass("font-mono tabular-nums whitespace-nowrap"))
                          .children(formatFileSize(file.sizeBytes)),
                        h.td
                          .class(tableCellClass("whitespace-nowrap"))
                          .children(
                            h.span
                              .class(badgeClass(file.status === "ready" ? "success" : "warning"))
                              .children(file.status),
                          ),
                        showOwnerColumn
                          ? h.td.class(tableCellClass("whitespace-nowrap")).children(
                              h.button
                                .attr("type", "button")
                                .attr("data-testid", `owner-badge-${file.id}`)
                                .attr(
                                  "aria-label",
                                  `Filter files by owner ${isOwnFile ? "You" : file.userId}`,
                                )
                                .on("click", options.onFilterUser(file.userId))
                                .class(
                                  badgeClass(
                                    isOwnFile ? "secondary" : "tertiary",
                                    "cursor-pointer hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                  ),
                                )
                                .children(isOwnFile ? "You" : isShortOwnerId(file.userId)),
                            )
                          : undefined,
                        h.td
                          .class(
                            tableCellClass(
                              "whitespace-nowrap text-xs font-mono text-on-surface-variant tabular-nums",
                            ),
                          )
                          .children(formatUtcDateTime(file.createdAt)),
                        h.td.class(tableCellClass("whitespace-nowrap text-right")).children(
                          h.div.class("inline-flex items-center justify-end gap-1.5").children(
                            Button(h, {
                              props: {
                                type: "button",
                                disabled: activeDownload !== undefined || isDeleting,
                                focusableWhenDisabled: true,
                              },
                              onPress: options.onDownloadDirect(file),
                              variant: "outline",
                              size: "sm",
                            })
                              .attr("data-testid", `download-direct-${file.id}`)
                              .attr("aria-label", `Download ${file.originalName}`)
                              .children(
                                isDownloadingDirect
                                  ? Spinner(h, { className: "size-3.5" })
                                  : Icon(h, Download, { className: "size-3.5" }),
                                isDownloadingDirect ? "Downloading…" : "Download",
                              ),
                            Button(h, {
                              props: {
                                type: "button",
                                disabled: activeDownload !== undefined || isDeleting,
                                focusableWhenDisabled: true,
                              },
                              onPress: options.onDownloadPresigned(file),
                              variant: "ghost",
                              size: "sm",
                            })
                              .attr("data-testid", `download-presigned-${file.id}`)
                              .attr("aria-label", `Open signed link for ${file.originalName}`)
                              .children(
                                isDownloadingPresigned
                                  ? Spinner(h, { className: "size-3.5" })
                                  : Icon(h, ExternalLink, { className: "size-3.5" }),
                                isDownloadingPresigned ? "Opening…" : "Signed Link",
                              ),
                            Can(h, {
                              resource: "file",
                              action: "delete",
                              ownerId: file.userId,
                              children: () =>
                                Button(h, {
                                  props: {
                                    type: "button",
                                    disabled: isDeleting,
                                    focusableWhenDisabled: true,
                                  },
                                  onPress: options.onRequestDelete(file),
                                  variant: "ghost",
                                  size: "icon",
                                  className:
                                    "size-8 text-destructive hover:bg-destructive-container hover:text-on-destructive-container",
                                })
                                  .attr("data-testid", `delete-file-${file.id}`)
                                  .attr("aria-label", `Delete ${file.originalName}`)
                                  .children(
                                    isDeleting
                                      ? Spinner(h, { className: "size-3.5" })
                                      : Icon(h, Trash2, { className: "size-4" }),
                                  ),
                            }),
                          ),
                        ),
                      );
                  }),
                ),
              ),
            ),
      canGoBack || nextCursor !== undefined
        ? h.nav
            .attr("aria-label", "Files pagination")
            .class("flex items-center justify-between gap-3 pt-1")
            .children(
              options.hasPreviousHistory
                ? Button(h, {
                    props: { type: "button" },
                    onPress: options.onPreviousPage,
                    variant: "outline",
                    size: "sm",
                  })
                    .attr("data-testid", "files-prev-page")
                    .children(Icon(h, ChevronLeft, { className: "size-4" }), "Previous")
                : options.activeCursor !== undefined
                  ? Button(h, {
                      props: { type: "button" },
                      onPress: options.onFirstPage,
                      variant: "outline",
                      size: "sm",
                    })
                      .attr("data-testid", "files-first-page")
                      .children(Icon(h, ChevronLeft, { className: "size-4" }), "First Page")
                  : h.span.class("inline-block"),
              nextCursor !== undefined
                ? Button(h, {
                    props: { type: "button" },
                    onPress: options.onNextPage(nextCursor),
                    variant: "outline",
                    size: "sm",
                  })
                    .attr("data-testid", "files-next-page")
                    .children("Next", Icon(h, ChevronRight, { className: "size-4" }))
                : h.span.class("inline-block"),
            )
        : undefined,
    );
}
