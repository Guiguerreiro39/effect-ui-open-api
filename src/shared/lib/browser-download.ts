import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

export interface OpenSignedUrlOptions {
  readonly newTab?: boolean | undefined;
}

export interface BrowserDownloadShape {
  readonly openSignedUrl: (url: string, options?: OpenSignedUrlOptions) => Effect.Effect<void>;
}

const noopBrowserDownload: BrowserDownloadShape = {
  openSignedUrl: () => Effect.void,
};

const liveBrowserDownload: BrowserDownloadShape = {
  openSignedUrl: (url, options) =>
    Effect.sync(() => {
      if (typeof document === "undefined") {
        return;
      }
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.rel = "noopener noreferrer";
      if (options?.newTab !== false) {
        anchor.target = "_blank";
      }
      anchor.click();
    }),
};

/**
 * Thin `BrowserDownload` Effect `Service` (`ADR-0009`) isolating presigned download URL
 * navigation behind a detached `<a rel="noopener noreferrer">` in browser builds, a no-op
 * on SSR, and a recording fake in tests so feature code never touches `document` directly.
 */
export class BrowserDownload extends Context.Service<BrowserDownload, BrowserDownloadShape>()(
  "@app/BrowserDownload",
) {
  static readonly layerBrowser: Layer.Layer<BrowserDownload> = Layer.succeed(
    BrowserDownload,
    liveBrowserDownload,
  );

  static readonly layerServer: Layer.Layer<BrowserDownload> = Layer.succeed(
    BrowserDownload,
    noopBrowserDownload,
  );

  static readonly layerNoop: Layer.Layer<BrowserDownload> = BrowserDownload.layerServer;
}
