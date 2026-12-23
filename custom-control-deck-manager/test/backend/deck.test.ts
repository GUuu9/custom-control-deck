import { wifiDevice, windowsWireless } from '../../src/backend/services/wirelessControl.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeckRepository } from '../../src/backend/repository/deck.repository.ts';
import { buttonCount, executionMessage } from '../../src/shared/deck.ts';
import { audioScript, mediaScript } from '../../src/backend/services/macControl.ts';
import { DeckUsecase } from '../../src/backend/usecases/deck.usecase.ts';

test('only a picked and saved target can run, including after restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deck-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'settings.json');
  const path = join(dir, '문서 1.pdf');
  const calls: string[] = [];
  const create = () => new DeckUsecase(new DeckRepository(file), {
    control: async name => { calls.push(name); },
    pick: async () => path, check: () => 'pdf', run: async p => { calls.push(p); },
  });
  const deck = create();
  for (const id of [0, 7, 1.5, '1', 1]) await assert.rejects(deck.handle('runButton', { id }));
  await assert.rejects(deck.handle('saveButtons', [{ id: 1, path, label: '문서' }]));
  const { token } = await deck.handle('pickTarget', 1) as { token: string };
  await deck.handle('saveButtons', [{ id: 1, token, label: '문서' }]);
  await create().handle('runButton', { id: 1, path: 'fake' });
  assert.deepEqual(calls, [path]);
  await deck.handle('saveButtons', [{ id: 1, clear: true }]);
  await assert.rejects(deck.handle('runButton', { id: 1 }));
  const repo = new DeckRepository(file);
  const slots = Array.from({ length: buttonCount }, (_, i) => ({ id: i + 1, label: '문서', path }));
  repo.save(slots);
  assert.deepEqual(repo.read(), slots);
  await create().handle('runButton', { id: 18 });
  assert.deepEqual(calls, [path, path]);
  await assert.rejects(deck.handle('saveButtons', [{ id: buttonCount + 1, clear: true }]));
  await deck.handle('saveButtons', [{ id: 18, control: 'mute' }]);
  await create().handle('runButton', { id: 18 });
  assert.equal(calls.at(-1), 'mute');
  await assert.rejects(deck.handle('saveButtons', [{ id: 18, control: 'constructor' }]));
  assert.equal(repo.read().find(slot => slot.id === 18)?.control, 'mute');
  await deck.handle('saveButtons', [{ id: 18, control: 'playPause' }]);
  await create().handle('runButton', { id: 18 });
  assert.equal(calls.at(-1), 'playPause');
  writeFileSync(file, '{');
  await assert.rejects(deck.handle('listButtons', null));
});

test('edits across pages save together and rejected batches preserve the file and picks', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deck-batch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = new DeckRepository(join(dir, 'settings.json'));
  const original = [{ id: 1, label: '기존', path: join(dir, 'old.pdf') }];
  repo.save(original);
  const paths = [join(dir, 'a.pdf'), join(dir, 'b.pdf')];
  let index = 0;
  const deck = new DeckUsecase(repo, {
    pick: async () => paths[index++], check: () => 'pdf', control: async () => {}, run: async () => {},
  });
  assert.deepEqual(await deck.handle('listButtons', null), [{ id: 1, file: 'old.pdf' }]);
  const a = await deck.handle('pickTarget', 7) as { token: string };
  const b = await deck.handle('pickTarget', 18) as { token: string };
  const edits = [{ id: 1, clear: true }, { id: 7, token: a.token }];
  await assert.rejects(deck.handle('saveButtons', [...edits, { id: 18, token: a.token }]));
  await assert.rejects(deck.handle('saveButtons', [...edits, { id: 7, clear: true }]));
  assert.deepEqual(repo.read(), original);
  await deck.handle('saveButtons', [...edits, { id: 18, token: b.token }]);
  assert.deepEqual(repo.read(), [
    { id: 7, label: '7', path: paths[0] }, { id: 18, label: '18', path: paths[1] },
  ]);
  await assert.rejects(deck.handle('saveButtons', edits));
});

test('Mac audio checks support before attempting any change', () => {
  for (const command of ['quieter', 'louder', 'mute'] as const) {
    const script = audioScript(command);
    assert.match(script, /if previousValue is missing value then return "unsupported"[\s\S]+set volume output/);
  }
  assert.match(executionMessage('unsupportedAudio'), /does not support this control/);
});

test('display slots persist without execution and reject ambiguous or unknown targets', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'tiles-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'settings.json');
  const create = () => new DeckUsecase(new DeckRepository(file), {
    pick: async () => null, check: () => 'pdf', control: async () => {}, run: async () => {},
  });
  await create().handle('saveButtons', [{ id: 1, control: 'mute' }]);
  await create().handle('saveButtons', [{ id: 1, display: 'clock' }, { id: 18, display: 'temperature' }]);
  await assert.rejects(create().handle('runButton', { id: 1 }), /Not executable/);
  await assert.rejects(create().handle('saveButtons', [{ id: 1, display: 'clock', control: 'mute' }]));
  await assert.rejects(create().handle('saveButtons', [{ id: 18, display: 'constructor' }]));
  assert.deepEqual(await create().handle('listButtons', null), [
    { id: 1, display: 'clock', file: 'Current time' }, { id: 18, display: 'temperature', file: 'CPU temperature' },
  ]);
  await create().handle('saveButtons', [{ id: 1, clear: true }, { id: 18, control: 'mute' }]);
  assert.deepEqual(await create().handle('listButtons', null), [{ id: 18, control: 'mute', file: 'Toggle mute' }]);
});

test('macOS transport keys use distinct NX key codes', () => {
  assert.match(mediaScript('playPause'), /16 << 16/);
  assert.match(mediaScript('nextTrack'), /17 << 16/);
  assert.match(mediaScript('previousTrack'), /18 << 16/);
});

test('reordering resolves saved files before swaps and preserves moved picker tokens', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deck-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = new DeckRepository(join(dir, 'settings.json'));
  const paths = ['a', 'b', 'c'].map(folder => join(dir, folder, 'same.pdf'));
  repo.save(paths.slice(0, 2).map((path, i) => ({ id: i + 1, label: String(i + 1), path })));
  const deck = new DeckUsecase(repo, {
    pick: async () => paths[2], check: () => 'pdf', control: async () => {}, run: async () => {},
  });
  const { token } = await deck.handle('pickTarget', 3) as { token: string };
  await assert.rejects(deck.handle('saveButtons', [{ id: 4, sourceId: 0, token: null }]));
  await deck.handle('saveButtons', [
    { id: 1, sourceId: 2, token: null }, { id: 2, sourceId: 1, token: null }, { id: 4, sourceId: 3, token },
  ]);
  assert.deepEqual(repo.read().map(b => [b.id, b.path]), [[1, paths[1]], [2, paths[0]], [4, paths[2]]]);
});

test('wireless controls target the selected radio without changing real adapters', async t => {
  assert.equal(wifiDevice('Hardware Port: Ethernet\nDevice: en0\nHardware Port: Wi-Fi\nDevice: en3'), 'en3');
  assert.equal(wifiDevice('Hardware Port: Ethernet\nDevice: en0'), undefined);
  const dir = mkdtempSync(join(tmpdir(), 'deck-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls: string[] = [];
  const deck = new DeckUsecase(new DeckRepository(join(dir, 'settings.json')), {
    pick: async () => null, check: () => 'pdf', run: async () => {},
    control: async name => { calls.push(name); return name + 'Off'; },
  });
  await deck.handle('saveButtons', [{ id: 1, control: 'wifi' }, { id: 2, control: 'bluetooth' }]);
  assert.match(executionMessage(await deck.handle('runButton', { id: 1 })), /Wi-Fi/);
  assert.match(executionMessage(await deck.handle('runButton', { id: 2 })), /USB/);
  assert.deepEqual(calls, ['wifi', 'bluetooth']);
  assert.match(windowsWireless('wifi'), /Kind -eq 'WiFi'/);
  assert.match(windowsWireless('bluetooth'), /Kind -eq 'Bluetooth'/);
});

test('slider queries and writes are restricted to the saved control and its range', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deck-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls: unknown[] = [];
  const deck = new DeckUsecase(new DeckRepository(join(dir, 'settings.json')), {
    pick: async () => null, check: () => 'pdf', run: async () => assert.fail(),
    control: async (name, value) => { calls.push([name, value]); return value ?? 43; },
  });
  await deck.handle('saveButtons', [
    { id: 1, control: 'louder' }, { id: 2, control: 'brightness' }, { id: 3, control: 'wifi' },
  ]);
  assert.equal(await deck.handle('runButton', { id: 1, kind: 1, level: null }), 43);
  assert.equal(await deck.handle('runButton', { id: 1, kind: 1, level: 0 }), 0);
  assert.equal(await deck.handle('runButton', { id: 2, kind: 2, level: 5 }), 5);
  for (const level of [0, 4, 101, 1.5, '50', NaN, undefined]) {
    await assert.rejects(deck.handle('runButton', { id: 2, kind: 2, level }));
  }
  await assert.rejects(deck.handle('runButton', { id: 1, kind: 2, level: 23 }));
  await assert.rejects(deck.handle('runButton', { id: 3, kind: 1, level: 23 }));
  assert.deepEqual(calls, [['volume', null], ['volume', 0], ['brightness', 5]]);
});

test('single keys and chords persist and invalid key data cannot replace assignments', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deck-keys-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'settings.json');
  const create = () => new DeckUsecase(new DeckRepository(file), {
    control: async () => {}, pick: async () => null, check: () => 'pdf', run: async () => {},
  });
  const saved = [{ id: 1, shortcut: 'F5' }, { id: 2, shortcut: 'Ctrl+Shift+S' }];
  await create().handle('saveButtons', saved);
  for (const shortcut of ['Ctrl', 'Alt+Alt+A', 'A+B', 'F13', 'Enter;exit', 1]) {
    await assert.rejects(create().handle('saveButtons', [{ id: 1, shortcut }]));
  }
  await assert.rejects(create().handle('saveButtons', [{ ...saved[0], control: 'mute' }]));
  assert.deepEqual(await create().handle('listButtons', undefined), [
    { ...saved[0], file: 'F5' }, { ...saved[1], file: 'Ctrl + Shift + S' },
  ]);
});

test('custom icons are scoped to one slot and only persisted by a complete save', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deck-icons-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const create = () => new DeckUsecase(new DeckRepository(join(dir,'buttons.json')), {
    control: async () => {}, pick: async () => null, check: () => 'pdf', run: async () => {},
  });
  const deck = create();
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAJ0lEQVR4nO3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAAAAAAAAAAIB3A0BAAAGP8slRAAAAAElFTkSuQmCC';
  await assert.rejects(deck.handle('buttonIcon',{id:1,image:'file:///tmp/test.png'}));
  const iconToken = await deck.handle('buttonIcon',{id:1,image});
  await assert.rejects(deck.handle('saveButtons',[{id:2,control:'mute',iconToken}]));
  const change = {id:1,display:'clock',iconToken};
  await assert.rejects(deck.handle('saveButtons',[change,{id:0,clear:true}]));
  assert.equal(await create().handle('buttonIcon',{id:1}),null);
  await deck.handle('saveButtons',[change]);
  assert.equal(await create().handle('buttonIcon',{id:1}),image);
  await assert.rejects(deck.handle('saveButtons',[change]));
  await deck.handle('saveButtons',[{id:1,display:'clock'}]);
  assert.equal(await create().handle('buttonIcon',{id:1}),null);
});
