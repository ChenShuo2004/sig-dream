import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createDesktopTracker, releaseVersion } from './desktopTracking.ts';
import { getUiClickSpec, getUiViewSpec } from '../../shared/tracking-registry.ts';

export type UpdateTrigger = 'startup' | 'scheduled' | 'manual';
const categories = ['network', 'checksum', 'signature', 'disk', 'other', 'not_applied'] as const;
export type UpdateErrorCategory = typeof categories[number];
type Check = { trigger: UpdateTrigger; metadata_only: boolean };
type Install = { target: string; mode: 'quit' | 'restart' };
type Failure = { outcome: 'failure'; error_category: UpdateErrorCategory };
type Prompt = { target: string; prompt: 'restart' | 'release' | 'notification' };
export type UpdateEvent =
  | ({ type: 'check_started' } & Check)
  | ({ type: 'check_finished'; target?: string } & Check & ({ outcome: 'current' | 'available' } | Failure))
  | ({ type: 'download_finished'; target?: string; duration_ms: number; differential: boolean; transferred_bytes?: number; total_bytes?: number } & ({ outcome: 'success' } | Failure))
  | ({ type: 'prompt_shown' } & Prompt)
  | ({ type: 'prompt_choice'; choice: 'restart_install' | 'later' | 'open_download' | 'skip_version' } & Prompt)
  | ({ type: 'prompt_failed'; action: 'show' | 'open' | 'skip' } & Prompt & Failure)
  | ({ type: 'install_started' } & Install)
  | ({ type: 'install_finished' } & Install & ({ outcome: 'success' } | Failure));

export function createUpdateTracking(
  appRoot: string, userData: string, version: string,
  tracker = createDesktopTracker(appRoot, version),
) {
  const marker = path.join(userData, 'pending-update.json');
  const current = releaseVersion(version);

  function capture(event: UpdateEvent) {
    const target = releaseVersion('target' in event ? event.target : undefined);
    const common = {
      current_version: current ?? 'unknown', target_version: target ?? 'unknown',
      platform: process.platform, arch: process.arch, update_source: 'stable', release_channel: 'stable',
    };
    const ctx = { surface: 'desktop' } as const;
    if (event.type === 'prompt_shown' || event.type === 'prompt_choice') {
      const area = 'desktop_update';
      const element = 'prompt';
      const ui = { ...common, page: 'other', area, element, prompt_kind: event.prompt };
      if (event.type === 'prompt_shown') {
        tracker.capture('element_viewed', { ...ui, ui_tier: getUiViewSpec(area, element).tier }, ctx);
      } else {
        tracker.capture('element_clicked', {
          ...ui, ui_tier: getUiClickSpec(area, element).tier, option_value: event.choice,
          nav_target: event.choice === 'open_download' ? 'external' : 'none',
        }, ctx);
      }
      return;
    }
    tracker.capture('desktop_update_' + event.type, {
      ...common,
      ...('trigger' in event && { trigger: event.trigger, metadata_only: event.metadata_only }),
      ...('mode' in event && { install_mode: event.mode }),
      ...('outcome' in event && { outcome: event.outcome }),
      ...('error_category' in event && { error_category: event.error_category }),
      ...(event.type === 'download_finished' && {
        duration_ms: event.duration_ms, differential: event.differential,
        ...(Number.isSafeInteger(event.transferred_bytes) && event.transferred_bytes! >= 0 && { transferred_bytes: event.transferred_bytes }),
        ...(Number.isSafeInteger(event.total_bytes) && event.total_bytes! >= 0 && { total_bytes: event.total_bytes }),
      }),
      ...(event.type === 'prompt_failed' && { prompt_kind: event.prompt, action: event.action }),
    }, ctx);
  }

  function report(event: UpdateEvent) {
    if (event.type === 'install_started' || event.type === 'install_finished') {
      // A normal quit can emit an installer error inside the synchronous OS
      // quit hook. Save only its category for the next launch in that case.
      const lateFailure = event.type === 'install_finished' && event.outcome === 'failure' && event.mode === 'quit';
      const target = releaseVersion(event.target);
      try {
        if (target && tracker.isActive() && (event.type === 'install_started' || lateFailure)) {
          writeFileSync(marker, JSON.stringify({
            target, mode: event.mode, ...(lateFailure && { error_category: event.error_category }),
          }), { mode: 0o600 });
        } else {
          unlinkSync(marker);
        }
      } catch { /* Never block installation. */ }
      if (lateFailure) return;
    }
    capture(event);
  }

  // Consume on the first launch even on mismatch or opt-out. Never forward
  // arbitrary fields from the marker or credit a later manual upgrade.
  try {
    const raw = readFileSync(marker, 'utf8');
    unlinkSync(marker);
    const pending = JSON.parse(raw);
    const target = releaseVersion(pending.target);
    const mode = pending.mode;
    if (target && (mode === 'restart' || mode === 'quit')) {
      const category = categories.find(value => value === pending.error_category);
      if (category) {
        capture({ type: 'install_finished', mode, target, outcome: 'failure', error_category: category });
      } else if (pending.error_category === undefined && current) {
        capture(target === current
          ? { type: 'install_finished', mode, target, outcome: 'success' }
          : { type: 'install_finished', mode, target, outcome: 'failure', error_category: 'not_applied' });
      }
    }
  } catch { /* Missing or unreadable marker. */ }

  return { report, flush: () => tracker.isActive() ? tracker.flush(1000) : undefined };
}
