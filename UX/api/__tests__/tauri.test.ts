import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
let reply: (cmd: string) => unknown = () => null;
vi.mock('@tauri-apps/api/core', () => {
  class Channel<T> { onmessage: (m: T) => void = () => {}; }
  return {
    Channel,
    convertFileSrc: (name: string, scheme: string) => `${scheme}://localhost/${name}`,
    invoke: async (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      const r = reply(cmd);
      if (r instanceof Error) throw r;
      if (r && typeof r === 'object' && '__reject' in r) throw (r as { __reject: unknown }).__reject;
      return r;
    },
  };
});

import { makeRow } from '../../features/library-grid/api';
import { ContractError } from '../../features/library-grid/types';
import { createTauriApi, toCmdError, toFaceQueryDto } from '../tauri';
import { CmdError } from '../types';

const last = () => calls.at(-1)!;
beforeEach(() => { calls.length = 0; reply = () => null; });

describe('query_faces', () => {
  it('fills every FaceQueryDto field with the 6a defaults (camelCase, no missing keys)', () => {
    expect(toFaceQueryDto({})).toEqual({
      text: null, vi: null, license: [], variable: null, italic: null, sourceIds: [], favoritesOnly: false, collectionId: null, tagIds: [],
      includeMissing: false, sort: 'auto', descending: false, offset: 0, limit: 100, axisFilters: [], hard: [], rawAxisRanges: [], faceKeys: null, classes: [], subclasses: [], traits: [], includeSecondary: false, confidentOnly: false, certainOnly: false, minConfidence: null,
      langs: [], langMode: 'all', badgeLang: null,
      weightClass: null, widthClass: null, varAxisMatch: { wght: true, wdth: true }, groupByFamily: false, anatomy: [], anatomyGroup: 'face', gfTags: [], foundries: [], designers: [], personality: [],
      otFeatures: [], otMode: 'all', color: null, formats: [], styleCount: null,
    });
  });

  it('passes the UI filters through and treats blank text as no text', () => {
    const d = toFaceQueryDto({ text: '  ', vi: 'full', favoritesOnly: true, tagIds: [3], faceKeys: [{ hashHex: 'a', faceIndex: 1 }], sort: 'match', offset: 200, limit: 100 });
    expect(d).toMatchObject({ text: null, vi: 'full', favoritesOnly: true, tagIds: [3], faceKeys: [{ hashHex: 'a', faceIndex: 1 }], sort: 'match', offset: 200 });
    expect(toFaceQueryDto({ text: 'phở' }).text).toBe('phở');
  });

  it('sends {q} and validates the page against the Plan 5 contract', async () => {
    const row = makeRow(0);
    reply = () => ({ total: 1, offset: 0, items: [row] });
    const page = await createTauriApi().queryFaces({ text: 'a' });
    expect(last().cmd).toBe('query_faces');
    expect(Object.keys(last().args)).toEqual(['q']);
    expect(page.items[0].faceId).toBe(row.faceId);
    reply = () => ({ total: 1, offset: 0, items: [{ ...row, surprise: 1 }] });
    await expect(createTauriApi().queryFaces({})).rejects.toBeInstanceOf(ContractError);
  });
});

describe('case/combo commands', () => {
  it('maps every Api method to its command with camelCase args and explicit nulls', async () => {
    const api = createTauriApi();
    const f = { hashHex: 'ab', faceIndex: 0 };
    const cases: Array<[() => Promise<unknown>, string, unknown]> = [
      [() => api.createCase(), 'create_case', { name: null, brief: null, settings: null }],
      [() => api.listCases(), 'list_cases', { includeDeleted: false }],
      [() => api.addToCase(null, [f]), 'add_to_case', { caseId: null, faces: [f], origin: null }],
      [() => api.addToCase(3, [f], 'peek'), 'add_to_case', { caseId: 3, faces: [f], origin: 'peek' }],
      [() => api.createCombo(3), 'create_combo', { caseId: 3, name: null, fromCombo: null }],
      [() => api.setComboSlot(5, 'body', null), 'set_combo_slot', { comboId: 5, role: 'body', face: null, note: null, style: null }],
      [() => api.reorderCombos(3, [2, 1]), 'reorder_combos', { caseId: 3, ids: [2, 1] }],
      [() => api.briefStarter({ uses: ['poster'], tones: [], needs: { vi: true, installedOnly: false, italic: false, variable: false, openLicense: false }, text: null }), 'brief_starter', { brief: { uses: ['poster'], tones: [], needs: { vi: true, installedOnly: false, italic: false, variable: false, openLicense: false }, text: null }, caseId: null }],
      [() => api.caseCompare(3, [1, 2]), 'case_compare', { caseId: 3, comboIds: [1, 2], lang: 'vi' }],
      [() => api.updateCase(3, { clearBrief: true }), 'update_case', { id: 3, patch: { name: null, brief: null, clearBrief: true, settings: null, viewState: null, samples: null } }],
    ];
    for (const [run, cmd, args] of cases) { await run(); expect(last()).toEqual({ cmd, args }); }
  });
});

describe('round2 contracts', () => {
  it('sends physical raw filters to query_faces, axis_stats and family pagination to similar_families', async () => {
    const api = createTauriApi();
    const q = { italic: true, sourceIds: [2], rawAxisRanges: [{ axis: 'slant_deg', range: [-25.5, 15] as [number, number] }], offset: 6, limit: 6 };
    expect(toFaceQueryDto(q).rawAxisRanges).toEqual(q.rawAxisRanges);
    await api.axisStats(q);
    await api.axisHistogram(q, 12);
    expect(last()).toEqual({ cmd: 'axis_histogram', args: { q: toFaceQueryDto(q), bins: 12 } });
    await api.axisStats(q);
    expect(last()).toEqual({ cmd: 'axis_stats', args: { q: toFaceQueryDto(q) } });
    const face = { hashHex: 'ab', faceIndex: 2 };
    await api.similarFamilies(face, { useImage: false }, q);
    expect(last()).toEqual({ cmd: 'similar_families', args: { face, opts: { weights: { proportion: 1, weight: 1, structure: 1, detail: 1 }, useImage: false, k: 12, viOnly: false, sourceIds: [], weightRange: null }, q: toFaceQueryDto(q) } });
  });
});

describe('classification commands', () => {
  it('maps to class_facets / set_classification_override / clear_classification_override', async () => {
    const api = createTauriApi();
    await api.classFacets({ classes: ['serif'], italic: true });
    expect(last()).toEqual({ cmd: 'class_facets', args: { q: toFaceQueryDto({ classes: ['serif'], italic: true }) } });
    const face = { hashHex: 'ab', faceIndex: 0 };
    await api.setClassificationOverride({ face, class: 'script', subclass: null });
    expect(last()).toEqual({ cmd: 'set_classification_override', args: { over: { face, class: 'script', subclass: null } } });
    await api.clearClassificationOverride(face);
    expect(last()).toEqual({ cmd: 'clear_classification_override', args: { face } });
  });
});

describe('compare_faces', () => {
  it('invokes the real command with lang and maps the fixture to the UI model', async () => {
    const wire = (await import('../../bindings/fixtures/compare_two.json')).default;
    reply = cmd => (cmd === 'compare_faces' ? wire : null);
    const faces = wire.faces.map(f => f.face);
    const c = await createTauriApi().compareFaces(faces);
    expect(last()).toEqual({ cmd: 'compare_faces', args: { faces, opts: { lang: 'vi' } } });
    expect(c.faces[0].face).toEqual(wire.baseline);
    expect(c.faces[0].extras?.vendorId).toBe(wire.faces[0].extras.vendorId);
  });
  it('rejects 1 or 9 faces without calling the backend and wraps backend errors', async () => {
    const api = createTauriApi();
    await expect(api.compareFaces([{ hashHex: 'a', faceIndex: 0 }])).rejects.toThrow();
    expect(calls).toHaveLength(0);
    reply = () => ({ __reject: { code: 'not_found', message: 'face' } });
    await expect(api.compareFaces([{ hashHex: 'a', faceIndex: 0 }, { hashHex: 'b', faceIndex: 0 }])).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('errors', () => {
  it('rejections become CmdError with code, message and detail', async () => {
    reply = () => ({ __reject: { code: 'nested_source', message: 'nested', detail: { existingId: 4, existingPath: '/F' } } });
    const e = await createTauriApi().addSource('/F/x').catch(x => x);
    expect(e).toBeInstanceOf(CmdError);
    expect([e.code, e.message, e.detail]).toEqual(['nested_source', 'nested', { existingId: 4, existingPath: '/F' }]);
    expect(last()).toEqual({ cmd: 'add_source', args: { path: '/F/x' } });
  });

  it('a bare string or an Error becomes code internal', () => {
    expect(toCmdError('boom')).toMatchObject({ code: 'internal', message: 'boom' });
    expect(toCmdError(new Error('x'))).toMatchObject({ code: 'internal', message: 'x' });
  });
});

describe('command arguments (camelCase keys of the 6a table)', () => {
  it('simple commands', async () => {
    const api = createTauriApi();
    await api.removeSource(3); expect(last()).toEqual({ cmd: 'remove_source', args: { sourceId: 3 } });
    await api.rescanSources(); expect(last().args).toEqual({ sourceIds: null });
    await api.rescanSources([1, 2]); expect(last().args).toEqual({ sourceIds: [1, 2] });
    await api.setFavorite({ hashHex: 'h', faceIndex: 0 }, true); expect(last()).toEqual({ cmd: 'set_favorite', args: { face: { hashHex: 'h', faceIndex: 0 }, on: true } });
    await api.tagFaces(5, [{ hashHex: 'h', faceIndex: 0 }]); expect(Object.keys(last().args)).toEqual(['tagId', 'faces']);
    await api.createCollection('Menu', null); expect(last().args).toEqual({ name: 'Menu', color: null });
    await api.getFace({ hashHex: 'h', faceIndex: 0 }, 'vi'); expect(last()).toMatchObject({ cmd: 'get_face', args: { lang: 'vi' } });
    await api.setSetting('ui.recent_views', '[]'); expect(last()).toEqual({ cmd: 'set_setting', args: { key: 'ui.recent_views', value: '[]' } });
    await api.setOnboardingStep(null); expect(last()).toEqual({ cmd: 'set_onboarding_step', args: { step: null } });
  });

  it('set_settings sends a full patch with null for what did not change', async () => {
    reply = () => ({});
    await createTauriApi().setSettings({ embedEnabled: true });
    expect(last().args).toEqual({ patch: { embedEnabled: true, licenseNoticeAck: null, uiLang: null, sampleText: null, projectViDefault: null, keepActiveOnExit: null, rescanOnLaunch: null, cloudPreviewDownload: null, cloudWatch: null, cloudAutoDownload: null, aiMcpRead: null, aiMcpCases: null, aiMcpOpenOnly: null, aiMcpActivate: null, aiMcpPaths: null, aiMcpFiles: null, aiMcpPreviews: null, onlineSourcesEnabled: null, updateCheckOnLaunch: null } });
  });

  it('AI bật/tắt font: lệnh và tên đối số đúng; lỗi already_undone thành CmdError', async () => {
    reply = () => ({ total: 0, entries: [] });
    await createTauriApi().listAiLog(20, 40); expect(last()).toEqual({ cmd: 'list_ai_log', args: { offset: 20, limit: 40 } });
    reply = () => null; await createTauriApi().clearAiLog(); expect(last().cmd).toBe('clear_ai_log');
    reply = () => ({ id: 9 }); await createTauriApi().undoAiActivation(9); expect(last()).toEqual({ cmd: 'undo_ai_activation', args: { logId: 9 } });
    reply = () => { throw { code: 'already_undone', message: 'x' }; };
    await expect(createTauriApi().undoAiActivation(9)).rejects.toMatchObject({ code: 'already_undone' });
  });

  it('similar fills the 6a defaults', async () => {
    await createTauriApi().similar({ hashHex: 'h', faceIndex: 0 });
    expect(last().args.opts).toEqual({ weights: { proportion: 1, weight: 1, structure: 1, detail: 1 }, useImage: true, k: 12, viOnly: false, sourceIds: [], weightRange: null });
    await createTauriApi().similar({ hashHex: 'h', faceIndex: 0 }, { k: 3, useImage: false });
    expect(last().args.opts).toMatchObject({ k: 3, useImage: false });
  });

  it('activation commands carry scope/proceed/force and a progress Channel', async () => {
    const api = createTauriApi();
    const faces = [{ hashHex: 'h', faceIndex: 0 }];
    const onProgress = vi.fn();
    await api.activationActivate(faces, { proceed: true, onProgress });
    expect(last().cmd).toBe('activation_activate');
    expect(last().args).toMatchObject({ faces, scope: null, proceed: true });
    const ch = last().args.onProgress as { onmessage(m: unknown): void };
    ch.onmessage({ done: 1, total: 2, hashHex: 'h' });
    expect(onProgress).toHaveBeenCalledWith({ done: 1, total: 2, hashHex: 'h' });
    const confirmed = [{ hashHex: 'h', existingPath: '/x/a.ttf' }];
    await api.activationReplace(faces, confirmed, { scope: 'persistent', onProgress });
    expect(last().cmd).toBe('activation_replace');
    expect(last().args).toMatchObject({ faces, scope: 'persistent', confirmed });
    await api.activationListReplaced();
    expect(last().cmd).toBe('activation_list_replaced');
    await api.activationRestoreReplaced(42);
    expect(last()).toEqual({ cmd: 'activation_restore_replaced', args: { id: 42 } });
    await api.activationDeactivate(faces, { force: true });
    expect(last().args).toMatchObject({ faces, force: true });
    await api.activationActivateCollection(7, { scope: 'persistent' });
    expect(last().args).toMatchObject({ collectionId: 7, scope: 'persistent', proceed: false });
    await api.activationDeactivateCollection(7); expect(last().args).toMatchObject({ collectionId: 7 });
    await api.activationDeactivateCase(8); expect(last().cmd).toBe('activation_deactivate_case'); expect(last().args).toMatchObject({ caseId: 8 });
    await api.activationDeactivateAll(); expect(last().cmd).toBe('activation_deactivate_all');
    await api.activationSetKeep(true); expect(last()).toEqual({ cmd: 'activation_set_keep', args: { on: true } });
    await api.activationSetScope([{ hashHex: 'aa', faceIndex: 0 }], 'persistent'); expect(last()).toEqual({ cmd: 'activation_set_scope', args: { faces: [{ hashHex: 'aa', faceIndex: 0 }], scope: 'persistent' } });
    await api.activationAvailability(); expect(last()).toEqual({ cmd: 'activation_availability', args: { faces: [] } });
    await api.activationAvailability([{ hashHex: 'aa', faceIndex: 1 }]); expect(last().args).toEqual({ faces: [{ hashHex: 'aa', faceIndex: 1 }] });
  });
});

describe('Channels', () => {
  it('subscribe registers first, delivers events, and stops after unsubscribe', async () => {
    const got: unknown[] = [];
    const off = await createTauriApi().embedSubscribe(e => got.push(e));
    expect(last().cmd).toBe('embed_subscribe');
    const ch = last().args.onEvent as { onmessage(m: unknown): void };
    ch.onmessage({ kind: 'finished', totalDone: 3 });
    off();
    ch.onmessage({ kind: 'finished', totalDone: 4 });
    expect(got).toEqual([{ kind: 'finished', totalDone: 3 }]);
  });

  it('model_download streams to the callback', async () => {
    const got: unknown[] = [];
    await createTauriApi().modelDownload(e => got.push(e));
    (last().args.onEvent as { onmessage(m: unknown): void }).onmessage({ type: 'ready' });
    expect(got).toEqual([{ type: 'ready' }]);
  });

  it('modelRedownload surfaces busy as a CmdError', async () => {
    reply = () => ({ __reject: { code: 'busy', message: 'download in progress' } });
    const e = await createTauriApi().modelRedownload(() => {}).catch(x => x);
    expect([e instanceof CmdError, e.code]).toEqual([true, 'busy']);
  });
});

describe('preview and font URLs', () => {
  it('go through the fontatlas-preview / fontatlas-font schemes; TTC faces have no font URL', () => {
    const api = createTauriApi();
    const u = api.previewUrl({ hashHex: 'ab', faceIndex: 0 }, { text: 'Phở', px: 48, generation: 2, rendererVersion: 'r1' });
    expect(u).toBe('fontatlas-preview://localhost/ab_0_48.png?t=Phở&g=2&r=r1'.replace('Phở', encodeURIComponent('Phở')));
    expect(api.fontUrl({ hashHex: 'ab', faceIndex: 0 })).toBe('fontatlas-font://localhost/ab_0.font');
    expect(api.fontUrl({ hashHex: 'ab', faceIndex: 1 })).toBeNull();
  });
});

describe('pair_these', () => {
  it('invokes the real command with Vietnamese project flag, lang and maxCombos', async () => {
    const combos = (await import('../../bindings/fixtures/pair_these_combos.json')).default;
    reply = cmd => (cmd === 'pair_these' ? combos : null);
    const faces = [{ hashHex: 'a', faceIndex: 0 }, { hashHex: 'b', faceIndex: 0 }];
    const r = await createTauriApi().pairThese(faces, { projectVi: false, maxCombos: 2 });
    expect(last()).toEqual({ cmd: 'pair_these', args: { faces, opts: { projectVi: false, lang: 'vi', maxCombos: 2 } } });
    expect(r).toHaveLength(combos.length);
  });
  it('defaults to project Vietnamese on and 3 combos; validates 2–4 faces', async () => {
    reply = () => [];
    const api = createTauriApi();
    await api.pairThese([{ hashHex: 'a', faceIndex: 0 }, { hashHex: 'b', faceIndex: 0 }]);
    expect(last().args.opts).toEqual({ projectVi: true, lang: 'vi', maxCombos: 3 });
    await expect(api.pairThese([{ hashHex: 'a', faceIndex: 0 }])).rejects.toThrow();
  });
});

describe('save_png', () => {
  it('sends the suggested name and the PNG as base64 and returns the saved path (null when cancelled)', async () => {
    reply = cmd => (cmd === 'save_png' ? '/Users/me/Desktop/compare-a.png' : null);
    const api = createTauriApi();
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    expect(await api.savePng(png, 'compare-a.png')).toBe('/Users/me/Desktop/compare-a.png');
    expect(last()).toEqual({ cmd: 'save_png', args: { suggestedName: 'compare-a.png', pngBase64: btoa(String.fromCharCode(137, 80, 78, 71)) } });
    reply = () => null;
    expect(await api.savePng(png, 'x.png')).toBeNull();
  });
});

describe('duplicates', () => {
  it('maps duplicate_summary and duplicate_groups with the full FaceQueryDto', async () => {
    const groups = (await import('../../bindings/fixtures/duplicate_groups.json')).default;
    const sum = (await import('../../bindings/fixtures/duplicate_summary.json')).default;
    reply = cmd => (cmd === 'duplicate_groups' ? groups : cmd === 'duplicate_summary' ? sum : null);
    const api = createTauriApi();
    const q = { text: 'play', italic: false };
    expect(await api.duplicateSummary(q)).toEqual(sum);
    expect(last()).toEqual({ cmd: 'duplicate_summary', args: { q: toFaceQueryDto(q) } });
    expect(await api.duplicateGroups(q)).toHaveLength(groups.length);
    expect(last()).toEqual({ cmd: 'duplicate_groups', args: { q: toFaceQueryDto(q) } });
  });
});

describe('missing_chars', () => {
  it('sends the face and the already-segmented graphemes', async () => {
    reply = () => ['龍'];
    await expect(createTauriApi().missingChars({ hashHex: 'ab', faceIndex: 0 }, ['a', '龍'])).resolves.toEqual(['龍']);
    expect(last()).toEqual({ cmd: 'missing_chars', args: { face: { hashHex: 'ab', faceIndex: 0 }, chars: ['a', '龍'] } });
  });
});

describe('reveal_location', () => {
  it('sends the exact path', async () => {
    reply = () => null;
    await createTauriApi().revealLocation('/Users/u/Downloads/A.ttf');
    expect(last()).toEqual({ cmd: 'reveal_location', args: { path: '/Users/u/Downloads/A.ttf' } });
  });
});

describe('taxonomy v2 query flags', () => {
  it('toFaceQueryDto sends includeSecondary / confidentOnly / minConfidence (explicit null when unset)', async () => {
    const { toFaceQueryDto } = await import('../tauri');
    const d = toFaceQueryDto({ classes: ['slab'], includeSecondary: true, confidentOnly: true, minConfidence: 0.9 });
    expect([d.includeSecondary, d.confidentOnly, d.minConfidence]).toEqual([true, true, 0.9]);
    const e = toFaceQueryDto({});
    expect([e.includeSecondary, e.confidentOnly, e.minConfidence]).toEqual([false, false, null]);
  });
});

describe('duplicates resolve', () => {
  it('maps the nine commands with their exact argument names', async () => {
    const q = { text: 'inter' };
    await createTauriApi().resolvePreview({ type: 'all_safe' }, q);
    expect(last()).toEqual({ cmd: 'resolve_preview', args: { scope: { type: 'all_safe' }, q: toFaceQueryDto(q) } });
    await createTauriApi().resolvePreview({ type: 'group', kind: 'versions', key: 'K' });
    expect(last()).toEqual({ cmd: 'resolve_preview', args: { scope: { type: 'group', kind: 'versions', key: 'K' }, q: toFaceQueryDto({}) } });
    const req = { items: [{ kind: 'same_file' as const, key: 'k', keeperPath: '/a', loserPaths: ['/b'], memberPaths: ['/a', '/b'] }], action: 'trash' as const, explicitTrashPaths: ['/b'], mode: 'chosen' as const, joinBatch: 'b1' };
    await createTauriApi().resolveApply(req);
    expect(last()).toEqual({ cmd: 'resolve_apply', args: { req } });
    await createTauriApi().resolveUndo([3, 2]);
    expect(last()).toEqual({ cmd: 'resolve_undo', args: { ids: [3, 2] } });
    await createTauriApi().resolveList(true);
    expect(last()).toEqual({ cmd: 'resolve_list', args: { includeUndone: true } });
    await createTauriApi().duplicateIgnore('formats', 'k');
    expect(last()).toEqual({ cmd: 'duplicate_ignore', args: { kind: 'formats', key: 'k' } });
    await createTauriApi().duplicateUnignore('formats', 'k');
    expect(last()).toEqual({ cmd: 'duplicate_unignore', args: { kind: 'formats', key: 'k' } });
    await createTauriApi().duplicateIgnored();
    expect(last().cmd).toBe('duplicate_ignored');
    await createTauriApi().sourcePriority();
    expect(last().cmd).toBe('source_priority');
    await createTauriApi().setSourcePriority([2, 1]);
    expect(last()).toEqual({ cmd: 'set_source_priority', args: { ids: [2, 1] } });
  });
});

describe('R3/R6/R7 + activate-case commands', () => {
  it('maps to the right commands and argument names', async () => {
    const api = createTauriApi();
    await api.familyGroups({ sort: 'released', groupByFamily: true });
    expect(last().cmd).toBe('family_groups');
    expect(last().args.q).toMatchObject({ sort: 'released', groupByFamily: true });
    await api.renameTag(3, 'Retro');
    expect(last()).toEqual({ cmd: 'rename_tag', args: { id: 3, name: 'Retro' } });
    await api.deleteTag(3);
    expect(last()).toEqual({ cmd: 'delete_tag', args: { id: 3 } });
    await api.removeSourcePreview(7);
    expect(last()).toEqual({ cmd: 'remove_source_preview', args: { sourceId: 7 } });
    await api.removeSource(7);
    expect(last()).toEqual({ cmd: 'remove_source', args: { sourceId: 7 } });
    await api.activationActivateCase(5, { proceed: true });
    expect(last().cmd).toBe('activation_activate_case');
    expect(last().args).toMatchObject({ caseId: 5, scope: null, proceed: true });
  });

  it('revealSource / sourceDownloadCloud / sourceDownloadCancel use the source id (no free-form path) and the reports come back as-is', async () => {
    const api = createTauriApi();
    await api.revealSource(4);
    expect(last()).toEqual({ cmd: 'reveal_source', args: { sourceId: 4 } });
    const rep = { total: 3, downloaded: 2, failed: 1, cancelled: false, rescanQueued: true, firstFailureCode: 'cloud_timeout' };
    reply = cmd => (cmd === 'source_download_cloud' ? rep : true);
    expect(await api.sourceDownloadCloud(4, () => {})).toEqual(rep);
    expect(last().cmd).toBe('source_download_cloud');
    expect(Object.keys(last().args).sort()).toEqual(['onProgress', 'sourceId']);
    expect(await api.sourceDownloadCancel(4)).toBe(true);
    expect(last()).toEqual({ cmd: 'source_download_cancel', args: { sourceId: 4 } });
  });

  it('source_unavailable keeps its code, with an English sentence in the English UI', async () => {
    const api = createTauriApi();
    reply = () => ({ __reject: { code: 'source_unavailable', message: 'Thư mục của nguồn “X” hiện không truy cập được', detail: { sourceId: 4 } } });
    const e = await api.revealSource(4).catch(x => x);
    expect(e).toBeInstanceOf(CmdError);
    expect(e.code).toBe('source_unavailable');
    expect(e.detail).toEqual({ sourceId: 4 });
    expect(toCmdError({ code: 'source_unavailable', message: 'x' }).message).toBe('x'); // vi: giữ câu của backend
  });

  it('a duplicate tag name surfaces as CmdError conflict', async () => {
    reply = () => ({ __reject: { code: 'conflict', message: 'trùng tên', detail: null } });
    await expect(createTauriApi().renameTag(1, 'x')).rejects.toMatchObject({ code: 'conflict' });
  });
});

describe('subscribe: tên subscriber cố định theo nơi gọi', () => {
  type Ch = { onmessage: (m: unknown) => void };
  /** Hub giả theo đúng luật backend: sink khoá theo (kênh, subscriber); cùng khoá thì thay. */
  const hub = () => {
    const sinks = new Map<string, Ch>();
    const sync = () => {
      for (const c of calls) {
        if (!c.cmd.endsWith('_subscribe')) continue;
        sinks.set(`${c.cmd}:${(c.args.subscriber as string | null) ?? 'default'}`, c.args.onEvent as Ch);
      }
      calls.length = 0;
    };
    return { emit: (cmd: string, e: unknown) => { sync(); for (const [k, ch] of sinks) if (k.startsWith(cmd + ':')) ch.onmessage(e); }, size: () => { sync(); return sinks.size; } };
  };

  it('truyền subscriber xuống lệnh cho cả 5 kênh; không có thì null', async () => {
    const api = createTauriApi();
    await api.scanSubscribe(() => {}, 'scan.store');
    expect(last()).toMatchObject({ cmd: 'scan_subscribe', args: { subscriber: 'scan.store' } });
    await api.bootSubscribe(() => {}, 'boot.gate');
    expect(last().args.subscriber).toBe('boot.gate');
    await api.embedSubscribe(() => {}, 'model.store');
    expect(last().args.subscriber).toBe('model.store');
    await api.activationSubscribe(() => {}, 'activation.sync');
    expect(last().args.subscriber).toBe('activation.sync');
    await api.taskSubscribe(() => {}, 'taskhub');
    expect(last()).toMatchObject({ cmd: 'task_subscribe', args: { subscriber: 'taskhub' } });
    await api.scanSubscribe(() => {});
    expect(last().args.subscriber).toBeNull();
  });

  it('hai nơi (sidebar + onboarding) cùng nhận finished; tải lại cùng tên không nhân đôi', async () => {
    const api = createTauriApi(); const h = hub();
    const a: unknown[] = []; const b: unknown[] = [];
    await api.scanSubscribe(e => a.push(e), 'scan.store');
    await api.scanSubscribe(e => b.push(e), 'onboarding.scan');
    h.emit('scan_subscribe', { type: 'finished' });
    expect(a).toHaveLength(1); expect(b).toHaveLength(1);
    // tải lại: nơi gọi "scan.store" đăng ký lại (cùng tên) → thay sink cũ
    const a2: unknown[] = [];
    await api.scanSubscribe(e => a2.push(e), 'scan.store');
    h.emit('scan_subscribe', { type: 'finished' });
    expect(a).toHaveLength(1); expect(a2).toHaveLength(1); expect(b).toHaveLength(2);
    expect(h.size()).toBe(2);
  });

  it('lỗi cũ: không tên → mọi nơi dùng chung "default", nơi đến sau đá nơi trước', async () => {
    const api = createTauriApi(); const h = hub();
    const a: unknown[] = []; const b: unknown[] = [];
    await api.scanSubscribe(e => a.push(e)); await api.scanSubscribe(e => b.push(e));
    h.emit('scan_subscribe', { type: 'finished' });
    expect(a).toHaveLength(0); expect(b).toHaveLength(1);
  });

  it('huỷ đăng ký (off) làm callback ngừng nhận', async () => {
    const api = createTauriApi(); const h = hub(); const a: unknown[] = [];
    const off = await api.scanSubscribe(e => a.push(e), 'x');
    h.emit('scan_subscribe', 1); off(); h.emit('scan_subscribe', 2);
    expect(a).toEqual([1]);
  });
});


describe('Online Sources (gf_* / adobe_*)', () => {
  const fam = { family: 'Be Vietnam Pro', category: 'sans-serif', designers: ['X'], license: 'OFL', axes: ['wght'], subsets: ['latin', 'vietnamese'], styleCount: 9, state: 'notDownloaded', localCopy: false, localFaces: [] };
  it('gf_catalog_status và gf_catalog_refresh đi thẳng', async () => {
    reply = () => ({ available: true, repoCommit: 'abc', fetchedAt: 1764662400000, familyCount: 1900, offline: true, enabled: true });
    expect(await createTauriApi().gfCatalogStatus()).toMatchObject({ fetchedAt: 1764662400000, offline: true, enabled: true });
    await createTauriApi().gfCatalogRefresh(false);
    expect(last()).toEqual({ cmd: 'gf_catalog_refresh', args: { force: false } });
  });
  it('gf_catalog_search điền mặc định cho DTO truy vấn (mảng rỗng, null) và giữ mảng category/state + sort', async () => {
    reply = () => ({ total: 1, items: [fam] });
    const r = await createTauriApi().gfCatalogSearch({ query: 'be', category: ['sans-serif', 'serif'], state: ['active'], sort: 'dateAdded', offset: 0, limit: 120 });
    expect(last()).toEqual({ cmd: 'gf_catalog_search', args: { query: { query: 'be', category: ['sans-serif', 'serif'], subsets: [], vietnamese: false, axes: [], tags: [], license: null, state: ['active'], updatesOnly: false, sort: 'dateAdded', offset: 0, limit: 120 } } });
    // 'Có bản mới' → cờ updatesOnly riêng, không còn là một state
    await createTauriApi().gfCatalogSearch({ state: ['downloaded', 'updateAvailable'], offset: 0, limit: 10 });
    expect(last().args).toMatchObject({ query: { state: ['downloaded'], updatesOnly: true } });
    expect(r.items[0]).toMatchObject({ family: 'Be Vietnam Pro', styleCount: 9 });
  });
  it('xem trước: tên file → URL fontatlas-font; rỗng giữ rỗng', async () => {
    reply = () => [{ family: 'A', url: 'abc_0.font' }, { family: 'B', url: '' }];
    expect(await createTauriApi().gfPreviewFetch(['A', 'B'])).toEqual([{ family: 'A', url: 'fontatlas-font://localhost/abc_0.font' }, { family: 'B', url: '' }]);
    expect(last()).toEqual({ cmd: 'gf_preview_fetch', args: { families: ['A', 'B'] } });
  });
  it('tải/gỡ/hoàn tác/cập nhật/đổi thư mục/tắt/Adobe gọi đúng lệnh và tham số', async () => {
    const api = createTauriApi();
    reply = () => 't-1';
    expect(await api.gfDownload('Lato', true)).toBe('t-1');
    expect(last()).toEqual({ cmd: 'gf_download', args: { family: 'Lato', activate: true, auto: null } });
    await api.gfDownload('Lato', true, true);
    expect(last().args).toEqual({ family: 'Lato', activate: true, auto: true });
    await api.gfUpdate('Lato'); expect(last()).toEqual({ cmd: 'gf_update', args: { family: 'Lato' } });
    reply = () => ({ trashed: 2, undoToken: 'u' });
    expect((await api.gfRemoveDownload('Lato')).undoToken).toBe('u');
    await api.gfUndoRemove('u'); expect(last()).toEqual({ cmd: 'gf_undo_remove', args: { undoToken: 'u' } });
    await api.gfDeactivate('Lato'); expect(last()).toEqual({ cmd: 'gf_deactivate', args: { family: 'Lato' } });
    reply = () => [{ family: 'Lato', faceCount: 2 }];
    expect(await api.gfAutoRecent()).toEqual([{ family: 'Lato', faceCount: 2 }]); expect(last().cmd).toBe('gf_auto_recent');
    reply = () => ({ undone: 2 });
    expect(await api.gfAutoUndo('Lato')).toEqual({ undone: 2 }); expect(last()).toEqual({ cmd: 'gf_auto_undo', args: { family: 'Lato' } });
    reply = () => ({ families: [{ family: 'Acumin Pro', styles: [{ postScriptName: 'AcuminPro-Regular', style: 'Regular' }] }], scanning: false });
    expect((await api.adobeFamilies()).families[0]!.styles).toHaveLength(1); expect(last().cmd).toBe('adobe_fonts_list');
    expect((await api.adobeFontsRefresh()).scanning).toBe(false); expect(last().cmd).toBe('adobe_fonts_refresh');
    await api.adobeOpenCreativeCloud(); expect(last().cmd).toBe('adobe_open_creative_cloud');
  });
});

describe('Sao lưu dữ liệu + nhận Organized (M4)', () => {
  it('backup_status / backup_now / backup_restore gọi đúng lệnh; kind lạ coi là thủ công', async () => {
    const api = createTauriApi();
    reply = () => ({ busy: false, backups: [{ id: 'a', createdAt: 5, sizeBytes: 9, kind: 'auto' }, { id: 'b', createdAt: 4, sizeBytes: 8, kind: 'weird' }] });
    expect((await api.backupStatus()).backups.map(b => b.kind)).toEqual(['auto', 'manual']);
    reply = () => ({ id: 'c', createdAt: 6, sizeBytes: 7, kind: 'manual' });
    expect((await api.backupNow()).id).toBe('c'); expect(last().cmd).toBe('backup_now');
    reply = () => ({ restartRequired: true, safetyId: 's' });
    expect(await api.backupRestore('c')).toEqual({ restartRequired: true, safetyId: 's' });
    expect(last()).toEqual({ cmd: 'backup_restore', args: { id: 'c', remap: null } });
  });
  it('library_adopt_preview / library_adopt_organized', async () => {
    const api = createTauriApi();
    reply = () => ({ available: true, problem: null, libraryDir: '/x', files: 3, moves: 2 });
    expect((await api.libraryAdoptPreview()).moves).toBe(2); expect(last().cmd).toBe('library_adopt_preview');
    reply = () => ({ batchId: 4, moved: 2, failed: 0 });
    expect((await api.libraryAdoptOrganized()).batchId).toBe(4); expect(last().cmd).toBe('library_adopt_organized');
  });
});

describe('Google Fonts tags', () => {
  it('gọi đúng lệnh và truyền bộ lọc dạng FaceQueryDto', async () => {
    const api = createTauriApi();
    await api.gfFaceTags({ hashHex: 'ab', faceIndex: 0 });
    expect(last()).toEqual({ cmd: 'gf_face_tags', args: { face: { hashHex: 'ab', faceIndex: 0 } } });
    reply = () => [];
    await api.gfTagFacets({ gfTags: ['/Expressive/Calm'] });
    expect(last().cmd).toBe('gf_tag_facets');
    expect((last().args.q as { gfTags: string[] }).gfTags).toEqual(['/Expressive/Calm']);
  });
});
