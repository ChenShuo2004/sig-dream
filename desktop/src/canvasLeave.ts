import type { BrowserWindow } from 'electron';

// Keep the sidecar alive until the renderer finishes. Only the main process
// prompts, so a late renderer reply cannot display another dialog or discard edits.
export function guardCanvasLeave(
  win: BrowserWindow,
  shuttingDown: () => boolean,
  confirmDiscard: () => Promise<boolean>,
  { canFlush = () => true, onCloseApproved }: {
    canFlush?: () => boolean;
    onCloseApproved?: () => void;
  } = {},
) {
  let checking = false;
  let closing = false;
  let reloading = false;

  async function afterCanvasSave(action: 'close' | 'reload' | 'quit', proceed: () => void | Promise<void | false>) {
    if (checking || closing || shuttingDown() || win.isDestroyed()) return;
    checking = true;
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      // There is nothing to flush before the first load or after a renderer crash.
      // A live editor still needs this guard even when its service is offline.
      let saved = !canFlush();
      let unresponsive = false;
      try {
        if (!saved) saved = await Promise.race([
          win.webContents.executeJavaScript('window.flushCanvasSaves?.() ?? true'),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Canvas flush timed out')), 7500);
          }),
        ]);
      } catch {
        unresponsive = true;
      } finally {
        clearTimeout(timer);
      }
      if (win.isDestroyed()) return;
      if (!saved && canFlush() && (!await confirmDiscard() || win.isDestroyed())) return;
      if (action === 'reload') reloading = true;
      else closing = true;
      // A hung renderer may never dispatch beforeunload. Start shutdown first
      // so window-all-closed cannot race the updater's quitAndInstall.
      try {
        if (action === 'close') onCloseApproved?.();
        if (!unresponsive || action !== 'close') {
          // Final update validation can abort an approved restart.
          if (await proceed() === false) closing = false;
        }
      } catch (error) {
        closing = reloading = false;
        throw error;
      }
      if (unresponsive && closing && !win.isDestroyed()) win.destroy();
    } finally {
      checking = false;
    }
  }

  win.on('close', event => {
    if (closing || shuttingDown()) return;
    event.preventDefault();
    void afterCanvasSave('close', () => win.close());
  });
  win.webContents.on('will-prevent-unload', event => {
    // Electron uses preventDefault here to override a renderer veto.
    if (closing || reloading || shuttingDown()) event.preventDefault();
  });
  win.webContents.on('did-finish-load', () => { reloading = false; });
  win.webContents.on('did-fail-load', () => { reloading = false; });
  return afterCanvasSave;
}
