import { invoke, SeelenCommand } from "@seelen-ui/lib";

/**
 * The tray icon images are kept in memory by the background process and requested on demand
 * as `data:image/png;base64,...` URIs, the tray events only carry the image hash so they stay
 * small no matter how big or how many icons are.
 *
 * This cache requests every image once per webview (deduplicated by image hash) and shares
 * the result between all the consumers of the webview (tray popup, toolbar, dock...).
 */
class TrayIconImages {
  /** Data URIs of the already loaded images, by image hash. */
  private _uris = $state.raw<ReadonlyMap<string, string>>(new Map());
  /** Requests in flight, by image hash. */
  private _pending = new Map<string, Promise<void>>();
  /** `sessionId + hash` of the images that could not be loaded, not requested again. */
  private _failed = $state.raw<ReadonlySet<string>>(new Set());

  /** Reactive: data URI of the image with the given hash, `undefined` while it is not loaded. */
  get(hash: string | null | undefined): string | undefined {
    return hash ? this._uris.get(hash) : undefined;
  }

  /** Whether the image with the given hash is still being requested. */
  isLoading(hash: string | null | undefined): boolean {
    return !!hash && this._pending.has(hash);
  }

  /**
   * Requests the image of the icon unless it is already loaded, being requested or failed.
   * Reactive: reading it tracks the cached images, so dependents are re-evaluated on load.
   */
  load(sessionId: string, hash: string | null | undefined): void {
    if (!hash || this._uris.has(hash) || this._pending.has(hash)) {
      return;
    }
    const key = `${sessionId}\0${hash}`;
    if (this._failed.has(key)) {
      return;
    }

    const request = invoke(SeelenCommand.GetSystemTrayIcon, { sessionId }).then(
      (uri) => {
        this._pending.delete(hash);
        if (uri) {
          const uris = new Map(this._uris);
          uris.set(hash, uri);
          this._uris = uris;
        } else {
          // the icon was removed or has no image, don't keep requesting it
          this.fail(key);
        }
      },
      (error) => {
        console.error(`Failed to load the image of the tray icon ${sessionId}:`, error);
        this._pending.delete(hash);
        this.fail(key);
      },
    );
    this._pending.set(hash, request);
  }

  private fail(key: string): void {
    const failed = new Set(this._failed);
    failed.add(key);
    this._failed = failed;
  }
}

export const trayIconImages = new TrayIconImages();
