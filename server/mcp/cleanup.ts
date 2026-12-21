import { existsSync } from 'node:fs';
import os from 'node:os';
import { restore } from '../agent-models/engine/index.ts';
import { Transaction } from '../agent-models/engine/transaction.ts';
import { cleanupInstalledMcpHosts } from './hosts.ts';

export async function cleanupLocalIntegrations(env: NodeJS.ProcessEnv = process.env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const failedHosts = await cleanupInstalledMcpHosts(env).catch(() => ['install-state']);
  // Use the restore engine directly. The service would also probe every CLI
  // to refresh the model picker, which is unnecessary during uninstall.
  if (existsSync(new Transaction(home).state)) {
    try {
      const conflicts = await restore(home, 'all');
      for (const conflict of conflicts) failedHosts.push(conflict.agent);
    } catch {
      failedHosts.push('agent-models');
    }
  }
  return { ok: !failedHosts.length, failedHosts: [...new Set(failedHosts)] };
}
