import type { BrowserWindow, Session } from 'electron';
import { isAllowedWebExternalUrl } from '../../shared/external-urls.ts';

export function isUiUrl(raw: string, uiUrl: string | null | undefined) {
  if (!uiUrl) return false;
  try {
    const url = new URL(raw);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password &&
      url.origin === new URL(uiUrl).origin;
  } catch {
    return false;
  }
}

export function allowPopupTarget(raw: string, origin: string) {
  if (!isAllowedWebExternalUrl(raw)) return false;
  const url = new URL(raw);
  if (url.username || url.password) return false;
  if (isUiUrl(raw, origin)) return url.pathname.startsWith('/api/');
  return true; // Only the system browser handles validated external web links.
}

// Recovery can replace the server on a different port. Never retain an old origin.
export function guardNavigation(win: BrowserWindow, currentUrl: () => string | undefined) {
  const guard = (event: { url: string; preventDefault(): void }) => {
    if (!isUiUrl(event.url, currentUrl())) event.preventDefault();
  };
  win.webContents.on('will-navigate', guard);
  win.webContents.on('will-redirect', guard);
}

export function secureWindow(win: BrowserWindow, currentUrl: () => string | null, defaultSession: Session,
  openExternal: (url: string) => Promise<void>) {
  const contents = win.webContents;
  const permitted = (permission: string) => permission === 'clipboard-sanitized-write' || permission === 'fullscreen';
  for (const session of new Set([defaultSession, contents.session])) {
    session.setDevicePermissionHandler(() => false);
    session.setPermissionCheckHandler((sender, permission, requestingOrigin, details) =>
      sender === contents && details.isMainFrame && permitted(permission) && isUiUrl(requestingOrigin, currentUrl()));
    session.setPermissionRequestHandler((sender, permission, callback, details) =>
      callback(sender === contents && permitted(permission) &&
        details.isMainFrame && isUiUrl(details.requestingUrl, currentUrl())));
  }
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    const uiUrl = currentUrl();
    if (uiUrl && allowPopupTarget(url, uiUrl)) void openExternal(url).catch(() => undefined);
    return { action: 'deny' };
  });
}
