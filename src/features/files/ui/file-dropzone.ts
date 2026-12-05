import type * as Html from "@effect/ui/html/Html";
import * as ByteSize from "effect/ByteSize";
import * as Option from "effect/Option";
import { UploadCloud, X } from "lucide";
import { FILE_DROP_ACCEPT, type UploadStrategy } from "#features/files/model/upload-rules";
import { Alert } from "#shared/ui/alert";
import { Button } from "#shared/ui/button";
import { FileDrop, type FileDropRejectReason, fileDropRootClass } from "#shared/ui/file-drop";
import { Icon } from "#shared/ui/icon";

export interface FileDropzoneOptions<Msg> {
  readonly strategy: UploadStrategy;
  readonly validationAlert: Option.Option<string>;
  readonly onPicked: (files: ReadonlyArray<File>) => Msg;
  readonly onRejected: (files: ReadonlyArray<File>, reason: FileDropRejectReason) => Msg;
  readonly onDismissAlert: Msg;
}

const DIRECT_BYTE_LIMIT = ByteSize.mebibytes(10);
const PRESIGNED_BYTE_LIMIT = ByteSize.mebibytes(100);

/**
 * Stateless dropzone view wrapping `@effect/ui-kit` `FileDrop` with `DESIGN.md` tokens
 * and an accessible `role="alert"` validation summary (`ADR-0009`, `ADR-0010`).
 */
export function FileDropzone<Msg>(h: Html.H<Msg>, options: FileDropzoneOptions<Msg>) {
  const maxLimitLabel = options.strategy === "direct" ? "10\u00A0MB" : "100\u00A0MB";

  return h.div.class("space-y-3").children(
    FileDrop(h, {
      key: `file-drop-${options.strategy}`,
      props: {
        accept: FILE_DROP_ACCEPT,
        multiple: true,
        maxSize: options.strategy === "direct" ? DIRECT_BYTE_LIMIT : PRESIGNED_BYTE_LIMIT,
      },
      onEmit: {
        Picked: ({ files }) => options.onPicked(files),
        Rejected: ({ files, reason }) => options.onRejected(files, reason),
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
