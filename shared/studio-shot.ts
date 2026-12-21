import type { Custom } from "./master-custom.ts";
import { dialogueText, editedLines, sceneSound } from "./scene-dialogue.ts";
import type { AssetRef, CanvasDocument, CanvasNode, ScriptShot } from "./types.ts";

export type ShotEdit = {
  dialogue?: string;
  plot?: string;
  duration?: number;
  // Original inputAssets index, so replacing one occurrence never changes another shot.
  inline?: Record<number, AssetRef | null>;
};

export function shotScript(doc: CanvasDocument, id: string) {
  for (const n of doc.nodes) {
    const row = n.data.scriptShots?.find((s) => s.videoNodeId === id);
    if (row) return row;
  }
}

export function shotDialogue(n: CanvasNode, row?: ScriptShot) {
  return row?.lines?.length
    ? dialogueText(row.lines)
    : (row?.dialogue ?? n.data.dialogueText ?? "");
}

function substitute(prompt: string, old: string, value: string, label: string) {
  if (old && prompt.includes(old)) return prompt.replaceAll(old, () => value);
  if (!value || prompt.includes(value)) return prompt;
  return [prompt, "【" + label + "】" + value].filter(Boolean).join("\n");
}

// Edit the linked row in place on the private canvas clone. Do not invalidate the
// entire storyboard node and every shot that happens to share it.
export function applyShotEdit(
  doc: CanvasDocument, n: CanvasNode, d: Custom, dirty: string[],
) {
  const edit = d.shotEdits?.[n.id];
  const data = n.data;
  let prompt = d.scripts[n.id] ?? data.prompt ?? "";
  if (!edit) return { prompt };
  const row = shotScript(doc, n.id);
  const old = shotDialogue(n, row);
  let error: string | undefined;
  if (edit.inline && data.inputAssets) {
    data.inputAssets = data.inputAssets.flatMap((a, j) => {
      const next = edit.inline?.[j];
      if (a.kind !== "image" || next === undefined) return [a];
      dirty.push(n.id);
      return next ? [{ ...next, role: a.role, category: a.category }] : [];
    });
  }
  const retime = edit.duration !== undefined && edit.duration !== (data.durationSec ?? 15);
  if (retime && edit.duration !== undefined) {
    data.durationSec = edit.duration;
    if (row) row.durationSec = edit.duration;
    dirty.push(n.id);
  }
  if (row && edit.plot !== undefined && edit.plot !== row.visualPrompt) {
    prompt = substitute(prompt, row.visualPrompt, edit.plot, "剧情");
    row.visualPrompt = edit.plot;
    dirty.push(n.id);
  }
  if (edit.dialogue !== undefined && edit.dialogue !== old ||
      retime && row?.lines?.length) {
    const text = edit.dialogue ?? old;
    const oldLines = row?.lines;
    if (oldLines?.length) {
      try {
        const lines = editedLines(text, oldLines, data.durationSec ?? row!.durationSec);
        const timed = sceneSound(oldLines);
        if (prompt.includes(timed)) {
          prompt = prompt.replace(timed, () => sceneSound(lines));
        } else if (prompt.includes(old) || (row?.dialogue && prompt.includes(row.dialogue))) {
          prompt = substitute(prompt, prompt.includes(old) ? old : row!.dialogue!, text, "对白");
        } else {
          // Replace quoted dialogue in place, leaving the camera cues around it intact.
          const embedded = oldLines.every(l => prompt.includes(l.text));
          if (embedded && lines.length === oldLines.length) {
            const pattern = oldLines.map(l => l.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
            const remaining = [...oldLines.keys()];
            prompt = prompt.replace(new RegExp(pattern, "gu"), original => {
              const at = remaining.findIndex(i => oldLines[i].text === original);
              return at < 0 ? original : lines[remaining.splice(at, 1)[0]].text;
            });
          } else {
            if (embedded) for (const line of oldLines) prompt = prompt.replace(line.text, "");
            prompt = substitute(prompt, "", text, "对白");
          }
        }
        row!.lines = lines;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
    } else {
      prompt = substitute(prompt, old, text, "对白");
    }
    if (row) row.dialogue = text;
    data.dialogueText = text;
    dirty.push(n.id);
    const audio = row?.audioNodeId && doc.nodes.find(a => a.id === row.audioNodeId);
    if (audio && !doc.nodes.some(node => node.data.scriptShots?.some(
      s => s !== row && s.audioNodeId === audio.id,
    ))) {
      audio.data.dialogueText = text;
      if (audio.data.prompt && old) audio.data.prompt = audio.data.prompt.replaceAll(old, () => text);
      dirty.push(audio.id);
    }
  }
  return { prompt, error };
}
