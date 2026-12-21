import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type { app } from 'electron';

export function updateProtocolFor(isolated: boolean) {
  return isolated ? 'opentv-update-candidate' : 'opentv-update';
}

type UpdateProtocol = ReturnType<typeof updateProtocolFor>;

// Chromium can prepend switches when forwarding second-instance on Windows.
// Never strip switches from the payload or let unrelated arguments through.
function chromiumSwitches(args: readonly string[]) {
  const seen = new Set<string>();
  for (const arg of args) {
    const name = arg.split('=', 1)[0];
    if (seen.has(name)) return false;
    seen.add(name);
    if (arg !== '--allow-file-access-from-files' &&
        !/^--source-app-id(?:=[^\s:]+)?$/.test(arg) &&
        !/^--original-process-start-time(?:=\d+)?$/.test(arg)) return false;
  }
  return true;
}

export function toastRequest(args: readonly string[], data?: unknown) {
  const forwarded = data !== null && typeof data === 'object' && 'updateToast' in data;
  if (!forwarded && !args.some(arg => /^opentv-update(?:-candidate)?:/i.test(arg))) return;

  // Prefer the original lock payload. An explicit rejection (null) or a
  // disagreement must never fall back to argv or normal project navigation.
  const uri = forwarded ? data.updateToast : args.at(-1);
  const valid = typeof uri === 'string' && uri === args.at(-1) && args.at(-2) === '--' &&
    chromiumSwitches(args.slice(0, -2)) &&
    /^opentv-update(?:-candidate)?:\/\/restart\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uri);
  return { updateToast: valid ? uri : null };
}

async function readMergedCommand(protocol: UpdateProtocol) {
  // Electron 43's isDefaultProtocolClient only reads HKCU. Check the merged
  // classes view for machine installs, preserving Unicode paths on any code page.
  const powershell = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await promisify(execFile)(powershell, [
    '-NoProfile', '-NonInteractive', '-Command',
    `[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Microsoft.Win32.Registry]::GetValue('HKEY_CLASSES_ROOT\\${protocol}\\shell\\open\\command', '', '')`,
  ], { windowsHide: true, timeout: 3000, maxBuffer: 8192 });
  return stdout.replace(/\r?\n$/, '');
}

export async function ownsUpdateProtocol(
  client: Pick<typeof app, 'getApplicationInfoForProtocol' | 'isDefaultProtocolClient'>,
  executable: string,
  updateProtocol: UpdateProtocol,
  mergedCommand = readMergedCommand,
) {
  try {
    const handler = await client.getApplicationInfoForProtocol(updateProtocol + '://restart/');
    if (handler.path.toLowerCase() !== executable.toLowerCase()) return false;
    if (client.isDefaultProtocolClient(updateProtocol, executable, ['--'])) return true;
    return (await mergedCommand(updateProtocol)).toLowerCase() === `"${executable}" -- "%1"`.toLowerCase();
  } catch {
    return false;
  }
}
