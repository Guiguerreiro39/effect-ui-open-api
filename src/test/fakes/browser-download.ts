import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import { BrowserDownload, type OpenSignedUrlOptions } from "#shared/lib/browser-download";

export interface RecordedBrowserDownload {
  readonly url: string;
  readonly newTab: boolean;
}

export interface BrowserDownloadRecorderShape {
  readonly recorded: () => Effect.Effect<ReadonlyArray<RecordedBrowserDownload>>;
  readonly clear: () => Effect.Effect<void>;
}

export class BrowserDownloadRecorder extends Context.Service<
  BrowserDownloadRecorder,
  BrowserDownloadRecorderShape
>()("@test/BrowserDownloadRecorder") {}

export interface TestBrowserDownloadHandle {
  readonly layer: Layer.Layer<BrowserDownload | BrowserDownloadRecorder>;
  readonly recorded: () => Effect.Effect<ReadonlyArray<RecordedBrowserDownload>>;
  readonly clear: () => Effect.Effect<void>;
}

/**
 * Browser-safe recording `BrowserDownload` fake (`ADR-0007`, `ADR-0009`).
 */
export function makeTestBrowserDownload(): TestBrowserDownloadHandle {
  const entriesRef = Ref.makeUnsafe<ReadonlyArray<RecordedBrowserDownload>>([]);

  const recorded = () => Ref.get(entriesRef);
  const clear = () => Ref.set(entriesRef, []);

  const serviceLayer = Layer.succeed(BrowserDownload, {
    openSignedUrl: (url: string, options?: OpenSignedUrlOptions) =>
      Ref.update(entriesRef, (prev) => [...prev, { url, newTab: options?.newTab !== false }]),
  });

  const recorderLayer = Layer.succeed(BrowserDownloadRecorder, { recorded, clear });

  return {
    layer: Layer.mergeAll(serviceLayer, recorderLayer),
    recorded,
    clear,
  };
}
