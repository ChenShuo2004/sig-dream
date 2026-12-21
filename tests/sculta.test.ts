import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { eventBus } from '../server/events.ts';
import {
  buildScultaAsset,
  getScultaStatus,
  renderScultaGlbView,
  SCULTA_PRESETS,
} from '../server/media/sculta.ts';
import { ProjectStore } from '../server/projects/store.ts';

describe('Sculta 3D Subprocess Integration', () => {
  const tempDirs: string[] = [];

  async function makeTempStore(): Promise<{
    store: ProjectStore;
    projectId: string;
    rootDir: string;
  }> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-sculta-test-'));
    tempDirs.push(dir);
    const store = new ProjectStore(dir);
    const { project } = await store.createProject({
      name: 'Sculta 3D Test Project',
      kind: 'short-drama',
      aspectRatio: '16:9',
    });
    return { store, projectId: project.id, rootDir: project.rootDir };
  }

  after(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('exports 5 practical short-drama / motion-comic presets in valid Sculta-Pipe', () => {
    assert.equal(SCULTA_PRESETS.length, 5);
    const ids = new Set<string>();
    for (const preset of SCULTA_PRESETS) {
      assert.ok(preset.id.length > 0);
      assert.ok(!ids.has(preset.id), `Duplicate preset id: ${preset.id}`);
      ids.add(preset.id);
      assert.ok(preset.name.length > 0);
      assert.ok(preset.nameEn.length > 0);
      assert.ok(['scene', 'prop', 'architecture'].includes(preset.category));
      assert.ok(preset.description.length > 0);
      assert.ok(preset.code.includes('mat('), `Preset ${preset.id} should assign semantic material slots`);
    }
  });

  it('reports Sculta engine availability cleanly via getScultaStatus()', async () => {
    const status = await getScultaStatus();
    assert.equal(typeof status.available, 'boolean');
    assert.equal(typeof status.npxAvailable, 'boolean');
    assert.ok(['native', 'npx', 'missing'].includes(status.mode));
    if (status.available) {
      assert.notEqual(status.mode, 'missing');
    } else {
      assert.equal(status.mode, 'missing');
    }
  });

  it('rejects empty code and missing projects before spawning Sculta', async () => {
    const { store, projectId } = await makeTempStore();

    await assert.rejects(
      () => buildScultaAsset(store, projectId, { name: 'empty', code: '   ' }),
      /cannot be empty/i,
    );

    await assert.rejects(
      () =>
        buildScultaAsset(store, 'non-existent-project', {
          name: 'cube',
          code: 'b = box(1, 1, 1, at=(0,0,0.5))',
        }),
      /Project not found/i,
    );
  });

  it('fails cleanly on invalid Sculta-Pipe syntax and builds real GLB + PNG + SVG on valid preset', async (t) => {
    const status = await getScultaStatus();
    if (!status.available) {
      t.skip('Neither native sculta nor npx is available in this environment');
      return;
    }

    const { store, projectId, rootDir } = await makeTempStore();

    // 1. Invalid syntax produces a clear error
    await assert.rejects(
      () =>
        buildScultaAsset(store, projectId, {
          name: 'broken-script',
          code: 'broken = box(1, 2, ???)',
        }),
      /Sculta build failed/i,
    );

    // 2. Valid preset builds real GLB + PNG + blueprint SVG + emits assets:updated
    const receivedEvents: string[] = [];
    const unsubscribe = eventBus.subscribe((ev) => {
      if (ev.projectId === projectId) {
        receivedEvents.push(ev.type);
      }
    });

    try {
      const preset = SCULTA_PRESETS[0];
      const result = await buildScultaAsset(store, projectId, {
        name: preset.id,
        code: preset.code,
        unit: preset.unit,
        views: 'quad',
        strict: true,
        drawBlueprint: true,
      });

      assert.ok(result.durationMs >= 0);
      assert.equal(result.glbAsset.kind, 'model3d');
      assert.equal(result.glbAsset.category, 'model3d');
      assert.ok(result.glbAsset.relativePath.startsWith('assets/3d/'));
      assert.ok(result.glbAsset.relativePath.endsWith('.glb'));

      const absGlb = path.join(rootDir, result.glbAsset.relativePath);
      assert.ok(existsSync(absGlb), 'GLB file should exist on disk');
      const glbHeader = (await readFile(absGlb)).subarray(0, 4).toString('ascii');
      assert.equal(glbHeader, 'glTF', 'GLB file should have valid binary glTF header');

      assert.ok(result.previewAsset, 'Studio preview PNG should be produced');
      assert.equal(result.previewAsset.kind, 'image');
      assert.equal(result.previewAsset.category, 'scene');
      const absPng = path.join(rootDir, result.previewAsset.relativePath);
      assert.ok(existsSync(absPng), 'Preview PNG should exist on disk');
      const pngMagic = (await readFile(absPng)).subarray(0, 4);
      assert.deepEqual([...pngMagic], [0x89, 0x50, 0x4e, 0x47], 'Preview should be valid PNG');

      assert.ok(result.blueprintAsset, '3-view SVG blueprint should be produced when drawBlueprint=true');
      const absSvg = path.join(rootDir, result.blueprintAsset.relativePath);
      assert.ok(existsSync(absSvg), 'Blueprint SVG should exist on disk');
      const svgText = await readFile(absSvg, 'utf8');
      assert.ok(svgText.includes('<svg'), 'Blueprint should contain valid SVG markup');

      // Reproducible .sculta source should also be saved
      const glbStem = path.basename(result.glbAsset.relativePath, '.glb');
      const absScript = path.join(rootDir, 'assets', 'scripts', `${glbStem}.sculta`);
      assert.ok(existsSync(absScript), 'Paired .sculta source script should be saved');

      assert.ok(result.lintSummary && result.lintSummary.length > 0, 'lintSummary should be populated');
      assert.ok(receivedEvents.includes('assets:updated'), 'assets:updated SSE event should be emitted');

      // Verify assets are listed in ProjectStore
      const models = await store.listProjectAssets(projectId, { kind: 'model3d' });
      assert.equal(models.length, 1);
      assert.equal(models[0].id, result.glbAsset.id);

      // 3. Re-render an additional camera angle from the built GLB
      const rendered = await renderScultaGlbView(store, projectId, {
        glbRelativePath: result.glbAsset.relativePath,
        views: 'iso',
        outputName: 'lamp-iso-angle',
      });
      assert.equal(rendered.previewAsset.kind, 'image');
      assert.equal(rendered.previewAsset.category, 'scene');
      const absIsoPng = path.join(rootDir, rendered.previewAsset.relativePath);
      assert.ok(existsSync(absIsoPng), 'Re-rendered ISO PNG should exist on disk');
      const isoMagic = (await readFile(absIsoPng)).subarray(0, 4);
      assert.deepEqual([...isoMagic], [0x89, 0x50, 0x4e, 0x47]);
    } finally {
      unsubscribe();
    }
  });
});
