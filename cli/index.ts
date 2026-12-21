#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OPENTV_INSTALLER_APP_VERSION } from '../server/mcp/hosts.ts';
import {
  CLI_EXIT,
  getBoolFlag,
  getStringFlag,
  parseArgv,
  type CliExitCode,
} from './args.ts';
import { CliClient, formatExitError } from './client.ts';
import { dispatchCommand, renderMainHelp } from './commands.ts';

export interface RunCliOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  forceLocal?: boolean;
  projectsRoot?: string;
  configPath?: string;
  serverUrl?: string;
  stdinReader?: () => Promise<string>;
}

export interface RunCliResult {
  exitCode: CliExitCode;
  stdout: string;
  stderr: string;
  payload?: Record<string, unknown>;
}

function formatHumanSummary(payload: Record<string, unknown>): string {
  const lines: string[] = [];
  if (typeof payload.studioUrl === 'string') lines.push(`Canvas: ${payload.studioUrl}`);
  if (typeof payload.projectId === 'string') lines.push(`Project: ${payload.projectId}`);
  if (typeof payload.canvasId === 'string') lines.push(`Canvas ID: ${payload.canvasId}`);
  if (typeof payload.nodeId === 'string') lines.push(`Node: ${payload.nodeId}`);
  if (typeof payload.absolutePath === 'string') lines.push(`Output: ${payload.absolutePath}`);
  if (typeof payload.copiedTo === 'string') lines.push(`Copied: ${payload.copiedTo}`);
  if (typeof payload.shimPath === 'string') lines.push(`CLI Shim: ${payload.shimPath}`);
  if (typeof payload.pathHint === 'string') lines.push(`Hint: ${payload.pathHint}`);
  if (lines.length === 0) {
    return JSON.stringify(payload, null, 2);
  }
  return lines.join('\n');
}

export async function runCli(
  argv: readonly string[],
  options: RunCliOptions = {},
): Promise<RunCliResult> {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  let human = false;
  let quiet = false;

  try {
    const parsed = parseArgv(argv);
    human = getBoolFlag(parsed, 'human', false);
    quiet = getBoolFlag(parsed, 'quiet', false);

    if (getBoolFlag(parsed, 'version', false)) {
      const version = env.OPENTV_APP_VERSION?.trim() || OPENTV_INSTALLER_APP_VERSION;
      const payload = { ok: true, version };
      return {
        exitCode: CLI_EXIT.OK,
        stdout: human ? `opentv ${version}\n` : JSON.stringify(payload, null, 2) + '\n',
        stderr: '',
        payload,
      };
    }

    if (getBoolFlag(parsed, 'help', false) || parsed.positionals.length === 0) {
      return {
        exitCode: CLI_EXIT.OK,
        stdout: renderMainHelp() + '\n',
        stderr: '',
      };
    }

    const forceLocal = options.forceLocal || getBoolFlag(parsed, 'local', false);
    const serverUrl = options.serverUrl || getStringFlag(parsed, 'server-url');
    const client = await CliClient.connect({
      forceLocal,
      serverUrl,
      projectsRoot: options.projectsRoot,
      configPath: options.configPath,
      env,
    });

    try {
      const data = await dispatchCommand(parsed, {
        cwd,
        env,
        client,
        stdinReader: options.stdinReader,
      });
      const envelope = { ok: true, data };
      const out = quiet
        ? ''
        : human
          ? formatHumanSummary(data) + '\n'
          : JSON.stringify(envelope, null, 2) + '\n';
      return {
        exitCode: CLI_EXIT.OK,
        stdout: out,
        stderr: '',
        payload: envelope,
      };
    } finally {
      await client.close();
    }
  } catch (error) {
    const formatted = formatExitError(error);
    const envelope = {
      ok: false,
      error: {
        code: formatted.code,
        message: formatted.message,
        ...(formatted.hint ? { hint: formatted.hint } : {}),
        ...(formatted.details ? { details: formatted.details } : {}),
      },
    };
    const stdout = human ? '' : JSON.stringify(envelope, null, 2) + '\n';
    const stderr = human
      ? `[opentv] ${formatted.message}${formatted.hint ? `\nHint: ${formatted.hint}` : ''}\n`
      : '';
    return {
      exitCode: formatted.exitCode,
      stdout,
      stderr,
      payload: envelope,
    };
  }
}

function canonicalEntryPath(filePath: string): string {
  const resolved = path.resolve(filePath);
  let canonical = resolved;
  try {
    canonical = realpathSync(resolved);
  } catch {
    canonical = resolved;
  }
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

export function isDirectCliEntry(
  entryArg: string | undefined = process.argv[1],
  moduleFilename: string = fileURLToPath(import.meta.url),
): boolean {
  if (!entryArg) return false;
  return canonicalEntryPath(entryArg) === canonicalEntryPath(moduleFilename);
}

if (isDirectCliEntry()) {
  runCli(process.argv.slice(2))
    .then((result) => {
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      process.exit(result.exitCode);
    })
    .catch((error) => {
      const msg = error instanceof Error ? error.stack || error.message : String(error);
      process.stderr.write(`[opentv] fatal error: ${msg}\n`);
      process.exit(CLI_EXIT.ERROR);
    });
}
