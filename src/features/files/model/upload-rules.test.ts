import { describe, expect, it } from "@effect/vitest";
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  FILE_DROP_ACCEPT,
  formatFileSize,
  inferUploadMimeType,
  MAX_DIRECT_BYTES,
  MAX_PRESIGNED_BYTES,
  maxBytesForStrategy,
  resolveUploadStrategy,
  validateUploadFile,
} from "#features/files/model/upload-rules";

describe("files/model/upload-rules (ADR-0009)", () => {
  it("enforces exact byte limits and the 8 allowed hono-open-api MIME types", () => {
    expect(MAX_DIRECT_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_PRESIGNED_BYTES).toBe(100 * 1024 * 1024);
    expect(ALLOWED_UPLOAD_MIME_TYPES).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "application/pdf",
      "text/plain",
      "text/csv",
      "application/json",
    ]);
    expect(FILE_DROP_ACCEPT).toContain("image/jpeg");
    expect(FILE_DROP_ACCEPT).toContain(".jpeg");
    expect(FILE_DROP_ACCEPT).toContain(".csv");
    expect(maxBytesForStrategy("direct")).toBe(MAX_DIRECT_BYTES);
    expect(maxBytesForStrategy("auto")).toBe(MAX_PRESIGNED_BYTES);
    expect(maxBytesForStrategy("presigned")).toBe(MAX_PRESIGNED_BYTES);
  });

  it("routes auto strategy to direct for <= 10 MiB and presigned for > 10 MiB", () => {
    expect(resolveUploadStrategy(MAX_DIRECT_BYTES, "auto")).toBe("direct");
    expect(resolveUploadStrategy(MAX_DIRECT_BYTES + 1, "auto")).toBe("presigned");
    expect(resolveUploadStrategy(1024, "presigned")).toBe("presigned");
    expect(resolveUploadStrategy(1024, "direct")).toBe("direct");
  });

  it("infers MIME types with parameter stripping and extension fallback", () => {
    expect(inferUploadMimeType("notes.txt", "text/plain; charset=utf-8")).toBe("text/plain");
    expect(inferUploadMimeType("photo.JPEG", "")).toBe("image/jpeg");
    expect(inferUploadMimeType("data.csv", "application/octet-stream")).toBe("text/csv");
    expect(inferUploadMimeType("archive.zip", "application/zip")).toBeNull();
    expect(inferUploadMimeType("script.exe", "")).toBeNull();
  });

  it("rejects 0-byte files, unsupported MIME types, and oversized files per strategy", () => {
    const empty = validateUploadFile({ name: "empty.txt", type: "text/plain", size: 0 }, "auto");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.code).toBe("empty-file");
    }

    const badType = validateUploadFile(
      { name: "malware.exe", type: "application/x-msdownload", size: 512 },
      "auto",
    );
    expect(badType.ok).toBe(false);
    if (!badType.ok) {
      expect(badType.code).toBe("invalid-type");
    }

    const tooBigDirect = validateUploadFile(
      { name: "big.pdf", type: "application/pdf", size: MAX_DIRECT_BYTES + 1 },
      "direct",
    );
    expect(tooBigDirect.ok).toBe(false);
    if (!tooBigDirect.ok) {
      expect(tooBigDirect.code).toBe("file-too-large");
    }

    const okAutoPresigned = validateUploadFile(
      { name: "big.pdf", type: "application/pdf", size: MAX_DIRECT_BYTES + 1 },
      "auto",
    );
    expect(okAutoPresigned).toEqual({
      ok: true,
      mimeType: "application/pdf",
      resolvedStrategy: "presigned",
    });

    const tooBigPresigned = validateUploadFile(
      { name: "huge.pdf", type: "application/pdf", size: MAX_PRESIGNED_BYTES + 1 },
      "auto",
    );
    expect(tooBigPresigned.ok).toBe(false);
    if (!tooBigPresigned.ok) {
      expect(tooBigPresigned.code).toBe("file-too-large");
    }

    const extFallback = validateUploadFile({ name: "metrics.json", type: "", size: 420 }, "auto");
    expect(extFallback).toEqual({
      ok: true,
      mimeType: "application/json",
      resolvedStrategy: "direct",
    });
  });

  it("formats byte sizes deterministically", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(10 * 1024 * 1024)).toBe("10.0 MB");
  });
});
