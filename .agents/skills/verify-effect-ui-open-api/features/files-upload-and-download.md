# Files Upload, Download, & Deletion (`files-upload-and-download`)

Verifies `/files` direct multipart upload, 3-step `Presigned Upload` with determinate progress, mid-flight cancellation (`CommandInterrupted`), paired direct/presigned downloads, `AlertDialog` permanent deletion, and offline `Story.fromLog` replay.

## Sub-features

- `strategy-switching`: `StrategySwitcher` toggles between `[data-testid="strategy-auto"]`, `[data-testid="strategy-direct"]`, and `[data-testid="strategy-presigned"]`.
- `direct-multipart-upload`: Uploads a small file via `POST /api/v1/files/upload` and adds the `ready` row to `Stored files`.
- `presigned-three-step-upload`: Executes `POST /api/v1/files/presign` → direct `PUT` to signed storage URL (`withCredentials: false`, determinate XHR progress) → `POST /api/v1/files/:id/complete`.
- `upload-cancellation`: Canceling an active upload interrupts `UploadFileCommand` (`CommandInterrupted`), aborts the XHR, and leaves zero orphaned `ready` files.
- `paired-downloads-and-delete`: `[data-testid="download-direct-<id>"]` and `[data-testid="download-presigned-<id>"]` deliver intact file content; `[data-testid="delete-file-<id>"]` opens `[data-testid="delete-file-dialog"]` and deletes upon confirming `[data-testid="confirm-delete-file-button"]`.
- `offline-story-replay`: Recorded `FilesWorkspace` wire frames replay with `divergence === undefined` under `pnpm verify:replay`.

## How to get to it (user POV)

- Sign in and click **Files** in the navigation bar (or open `http://127.0.0.1:3000/files`).
- Select a transfer strategy, drop or choose files in `[data-testid="files-dropzone"]`, monitor `[data-testid="upload-queue"]`, and use row actions in `Stored files`.

## Driving it with Stage A (Browser + DevTools MCP) & Stage B

Preconditions: Stage A on `:3000`, live `hono-open-api` on `:9999` with object storage (`/_storage/*` or configured S3/R2) reachable, authenticated browser session.

- **Direct upload**: Navigate to `/files`, click `[data-testid="strategy-direct"]`, and select a small test file (e.g. `.verification/sample.txt`). Record `seq`, wait via MCP `wait({ since, instance })` on `FilesWorkspace`, and assert Network shows `POST /api/v1/files/upload` (`201`) and the new `[data-testid="file-row-<id>"]` appears.
- **3-step `Presigned Upload`**: Click `[data-testid="strategy-presigned"]` and upload a test file (e.g. 2–5 MiB binary or image). Inspect Network and MCP `list_entries({ field: { name: "uploadId", value: "<uploadId>" } })` + `get_chain`:
  1. `POST /api/v1/files/presign` returns `pending` file record + signed URL.
  2. `PUT` to signed storage URL sends zero `Cookie` / `Authorization` headers (`withCredentials: false`) and streams determinate progress in `[data-testid="upload-item-<uploadId>"]`.
  3. `POST /api/v1/files/<id>/complete` promotes the record to `ready` and refreshes `Stored files`.
- **Cancel mid-upload (when throttled/large file)**: Start a presigned upload, click cancel while active, and verify MCP `list_entries` records `CommandInterrupted` on `UploadFileCommand` and the file does not appear as `ready`.
- **Paired downloads**: Trigger `[data-testid="download-direct-<id>"]` and `[data-testid="download-presigned-<id>"]`, verifying HTTP `200` and matching byte content/length.
- **AlertDialog delete & cleanup**: Click `[data-testid="delete-file-<id>"]` on every verification file, assert `[data-testid="delete-file-dialog"]` opens with the filename, click `[data-testid="confirm-delete-file-button"]`, wait via MCP `wait`, and confirm the row disappears from `Stored files`.
- **Export wire frames for replay**: Capture `FilesWorkspace` wire frames into `.verification/wire-log.json` and run `pnpm verify:replay .verification/wire-log.json --component FilesWorkspace`. Assert exit code `0` and `divergence: none`.
- **Stage B parity**: Against `node dist/server/index.js` on `:3000`, upload one small file, verify download, and delete it through `AlertDialog` with zero console errors.

## Gotchas

- `FilesWorkspace` keeps raw browser `File` objects out of TEA `Model` (storing them in `UploadFileRegistry`) so `Model` stays strictly `Schema`-serializable for `Story.fromLog`.
- Do not send credentials on presigned `PUT` requests; if CORS rejects a presigned `PUT`, check that `withCredentials` stayed `false` and `hono-open-api`'s `/_storage/*` proxy is reachable.
