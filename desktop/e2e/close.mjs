import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

export async function closePackagedApp(app, page, timeout = 8000, executablePath) {
  if (!app?.pid || app.exitCode !== null || app.signalCode) return;
  const exited = once(app, 'exit');
  const kill = setTimeout(() => app.kill('SIGKILL'), timeout);
  // Let before-quit stop the sidecar before removing the isolated home.
  if (process.platform === 'darwin' && executablePath) {
    // Closing the last window leaves a running macOS app. Ask the OS to quit it.
    try {
      execFileSync('swift', [fileURLToPath(new URL('./window.swift', import.meta.url)),
        String(app.pid), executablePath, 'Close'], { timeout });
    } catch (error) {
      app.kill('SIGKILL');
      await exited.finally(() => clearTimeout(kill));
      throw error;
    }
  } else if (page && !page.isClosed()) {
    void page.evaluate(() => { void window.__OPENTV_DESKTOP__.windowClose(); }).catch(() => {});
  } else {
    app.kill();
  }
  await exited.finally(() => clearTimeout(kill));
}
