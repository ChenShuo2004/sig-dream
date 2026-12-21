import { nativeStrings, type NativeLocale } from './i18n.ts';
import type { OpenTvTracker } from '../../server/tracking.ts';

export type DesktopTracker = Pick<OpenTvTracker, 'capture' | 'isActive'>;
type Phase = 'electron_ready' | 'sidecar_spawn' | 'sidecar_ready' | 'window_shown' | 'home_interactive';

export function startupTiming(now = () => performance.now()) {
  const offsets: Record<string, number> = { process_entry_ms: 0 };
  let completed = false;
  function mark(phase: Phase) {
    offsets[phase + '_ms'] ??= Math.round(now());
  }
  return {
    mark,
    home(tracker: DesktopTracker, warm: boolean) {
      if (completed) return;
      completed = true;
      mark('home_interactive');
      tracker.capture('desktop_startup', {
        ...offsets, platform: process.platform, arch: process.arch, startup_type: warm ? 'warm' : 'cold',
      }, { surface: 'desktop' });
    },
  };
}

export function splashUrl(light: boolean, locale: NativeLocale) {
  const html = `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>sig-dream</title><style>
      body{margin:0;display:grid;place-content:center;min-height:100vh;text-align:center;
        font:14px system-ui;background:${light ? '#f7f7f8;color:#111' : '#080808;color:#eee'};-webkit-app-region:drag}
      strong{font-size:24px;letter-spacing:-.7px}span{margin:12px 0;opacity:.72}
      progress{margin:auto;width:144px;height:4px;accent-color:currentColor}
    </style><strong>sig-dream</strong><span>${nativeStrings[locale].starting}</span><progress></progress>`;
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

// did-finish-load can precede React's lazy route commit. Observe only the
// first visible home frame, with no renderer-controlled metric payload.
export async function observeHome(win: { webContents: { executeJavaScript(code: string): Promise<boolean> } }) {
  return win.webContents.executeJavaScript(`new Promise(resolve => {
    const observer = new MutationObserver(check);
    const timer = setTimeout(() => { observer.disconnect(); resolve(false); }, 30000);
    function check() {
      if (!document.querySelector('[data-testid="home-view"]')) return;
      observer.disconnect();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve(!!document.querySelector('[data-testid="home-view"]')?.getClientRects().length);
      }));
    }
    observer.observe(document.body, { childList: true, subtree: true });
    check();
  })`).catch(() => false);
}
