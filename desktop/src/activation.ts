import { lstatSync } from 'node:fs';
import path from 'node:path';

export type Activation = { route: string } | { file: string };

// Match the entire wire format before any URL normalization or decoding. Links
// can preview a template or navigate to a project, never import a path or clone.
export function parseLink(raw: string, candidate: boolean): Activation | undefined {
  if (raw.length > 256 || /[\x00-\x20\x7f]/.test(raw)) return;
  const match = /^(opendesign-tv(?:-candidate)?):\/\/(open\/?\?project|template\/?\?id)=([a-zA-Z0-9_-]{1,128})$/.exec(raw);
  if (!match || match[1] !== (candidate ? 'opendesign-tv-candidate' : 'opendesign-tv')) return;
  return { route: match[2].startsWith('open') ? `/projects/${match[3]}/canvas` : `/?template=${match[3]}` };
}

export function findActivation(args: string[], candidate: boolean, cwd = process.cwd()): Activation | undefined {
  for (const arg of args) {
    if (arg.startsWith('-')) continue;
    if (/^[a-z][a-z0-9+.-]+:/i.test(arg)) return parseLink(arg, candidate);
    if (!/\.(?:odtv|opendesign-tv\.zip|opentv\.zip)$/i.test(arg)) continue;
    const file = path.resolve(cwd, arg);
    try {
      if (lstatSync(file, { throwIfNoEntry: false })?.isFile()) return { file };
    } catch {
      // A removable volume or another user's file can be inaccessible.
    }
  }
}
