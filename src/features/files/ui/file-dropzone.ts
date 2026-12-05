import * as Command from "@effect/ui/Command";
import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as ByteSize from "effect/ByteSize";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { UploadCloud, X } from "lucide";
import {
  type PickedFileMeta,
  PickedFileMetaSchema,
  type StagedPickedFile,
  StagedPickedFileSchema,
  StagePickedFilesCommand,
} from "#features/files/api/files";
import {
  FILE_DROP_ACCEPT,
  type UploadStrategy,
  UploadStrategySchema,
} from "#features/files/model/upload-rules";
import { Alert } from "#shared/ui/alert";
import { Button } from "#shared/ui/button";
import { FileDrop, FileDropRejectReason, fileDropRootClass } from "#shared/ui/file-drop";
import { Icon } from "#shared/ui/icon";

export interface FileDropzoneOptions<Msg> {
  readonly strategy: UploadStrategy;
  readonly validationAlert: Option.Option<string>;
  readonly onPicked: (files: ReadonlyArray<StagedPickedFile>) => Msg;
  readonly onRejected: (files: ReadonlyArray<PickedFileMeta>, reason: FileDropRejectReason) => Msg;
  readonly onDismissAlert: Msg;
}

const DIRECT_BYTE_LIMIT = ByteSize.mebibytes(10);
const PRESIGNED_BYTE_LIMIT = ByteSize.mebibytes(100);

const PendingRejectionSchema = Schema.Struct({
  files: Schema.Array(PickedFileMetaSchema),
  reason: FileDropRejectReason,
});

const FileDropzoneBridgeProps = Schema.Struct({
  strategy: UploadStrategySchema,
});

const FileDropzoneBridgeModel = Schema.Struct({
  stagingCount: Schema.Number,
  pendingRejections: Schema.Array(PendingRejectionSchema),
});

const FileDropzoneBridgeMessage = UiSchema.TaggedEnum({
  PickedRaw: { files: Schema.Array(Schema.instanceOf(File)) },
  StagedPicked: { files: Schema.Array(StagedPickedFileSchema) },
  RejectedRaw: {
    files: Schema.Array(PickedFileMetaSchema),
    reason: FileDropRejectReason,
  },
});

export const FileDropzoneBridgeEvents = UiSchema.TaggedEnum({
  Picked: { files: Schema.Array(StagedPickedFileSchema) },
  Rejected: {
    files: Schema.Array(PickedFileMetaSchema),
    reason: FileDropRejectReason,
  },
});

/**
 * Leaf bridge wrapping `@effect/ui-kit` `FileDrop` so raw browser `File` handles are staged
 * into the scoped `UploadFileRegistry` via `StagePickedFilesCommand` and only JSON-serializable
 * `StagedPickedFile` / `PickedFileMeta` events cross into `FilesWorkspace`.
 *
 * Buffers same-batch `Rejected` events while a `Picked` batch is staging so `FilesWorkspace`
 * always observes `Picked` before `Rejected` (matching `FileDrop`'s ordering contract).
 */
export const FileDropzoneBridge = Html.component({
  name: "FileDropzoneBridge",
  props: FileDropzoneBridgeProps,
  model: FileDropzoneBridgeModel,
  message: FileDropzoneBridgeMessage,
  events: FileDropzoneBridgeEvents,
  restore: false,
}).make({
  init: () => ({
    stagingCount: 0,
    pendingRejections: [],
  }),
  update: {
    PickedRaw: ($, { files }) => {
      if (files.length === 0) {
        return $.model;
      }
      return $.evolve({
        stagingCount: (count) => count + 1,
      }).run(
        StagePickedFilesCommand.make({ files }).pipe(
          Command.map((staged) => FileDropzoneBridgeMessage.StagedPicked({ files: staged })),
        ),
      );
    },
    StagedPicked: ($, { files }) => {
      const nextCount = Math.max(0, $.model.stagingCount - 1);
      if (nextCount === 0 && $.model.pendingRejections.length > 0) {
        const queued = $.model.pendingRejections;
        return $.evolve({
          stagingCount: 0,
          pendingRejections: [],
        }).emit(
          FileDropzoneBridgeEvents.Picked({ files }),
          ...queued.map((rejection) => FileDropzoneBridgeEvents.Rejected(rejection)),
        );
      }
      return $.evolve({
        stagingCount: nextCount,
      }).emit(FileDropzoneBridgeEvents.Picked({ files }));
    },
    RejectedRaw: ($, { files, reason }) => {
      if (files.length === 0) {
        return $.model;
      }
      if ($.model.stagingCount > 0) {
        return $.evolve({
          pendingRejections: (prev) => [...prev, { files, reason }],
        });
      }
      return $.emit(FileDropzoneBridgeEvents.Rejected({ files, reason }));
    },
  },
  view: (h) => {
    const maxLimitLabel = h.props.strategy === "direct" ? "10\u00A0MB" : "100\u00A0MB";

    return FileDrop(h, {
      key: `file-drop-${h.props.strategy}`,
      props: {
        accept: FILE_DROP_ACCEPT,
        multiple: true,
        maxSize: h.props.strategy === "direct" ? DIRECT_BYTE_LIMIT : PRESIGNED_BYTE_LIMIT,
      },
      onEmit: {
        Picked: ({ files }) => FileDropzoneBridgeMessage.PickedRaw({ files }),
        Rejected: ({ files, reason }) =>
          FileDropzoneBridgeMessage.RejectedRaw({
            files: files.map((file) => ({
              name: file.name,
              size: file.size,
              type: file.type,
            })),
            reason,
          }),
      },
      view: (drop) =>
        drop.root(h.div.attr("data-testid", "files-dropzone").class(fileDropRootClass())).children(
          h.span
            .class(
              "inline-flex size-12 items-center justify-center rounded-2xl bg-primary-fixed text-primary",
            )
            .children(Icon(h, UploadCloud, { className: "size-6" })),
          h.div
            .class("space-y-1 max-w-md")
            .children(
              h.p
                .class("text-title-md text-foreground font-display")
                .children(
                  drop.dragOver ? "Drop files to start uploading" : "Drop files here or browse",
                ),
              h.p
                .class("text-body-sm text-on-surface-variant text-pretty")
                .children(
                  `Supports JPEG, PNG, WebP, GIF, PDF, TXT, CSV, and JSON up to ${maxLimitLabel}. Up to 3 concurrent transfers.`,
                ),
            ),
          Button(h, {
            element: drop.trigger(h.button),
            variant: "outline",
            size: "default",
            className: "mt-1",
          }).children("Choose Files"),
        ),
    });
  },
});

/**
 * Dropzone view wrapping `FileDropzoneBridge` (`@effect/ui-kit` `FileDrop` + registry staging)
 * with `DESIGN.md` tokens and an accessible `role="alert"` validation summary (`ADR-0009`, `ADR-0010`).
 */
export function FileDropzone<Msg>(h: Html.H<Msg>, options: FileDropzoneOptions<Msg>) {
  return h.div.class("space-y-3").children(
    FileDropzoneBridge(h, {
      key: "file-dropzone-bridge",
      props: {
        strategy: options.strategy,
      },
      onEmit: {
        Picked: ({ files }) => options.onPicked(files),
        Rejected: ({ files, reason }) => options.onRejected(files, reason),
      },
    }),
    Option.isSome(options.validationAlert)
      ? Alert(h, {
          variant: "destructive",
          role: "alert",
          title: "Some files could not be uploaded",
          children: h.div
            .class("flex flex-wrap items-center justify-between gap-3 pt-0.5")
            .children(
              h.span
                .attr("data-testid", "files-validation-alert")
                .class("min-w-0 flex-1")
                .children(options.validationAlert.value),
              Button(h, {
                props: { type: "button" },
                onPress: options.onDismissAlert,
                variant: "ghost",
                size: "sm",
                className: "shrink-0",
              }).children(Icon(h, X, { className: "size-3.5" }), "Dismiss"),
            ),
        })
      : undefined,
  );
}
