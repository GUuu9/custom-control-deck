import { fileURLToPath } from 'node:url';
import { readPackage } from '../../src/backend/services/pluginPackage.ts';
import { parsePackage } from '../../src/shared/pluginSdk.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PluginService } from '../../src/backend/services/plugin.service.ts';
import { parsePlugin, lookup } from '../../src/shared/plugins.ts';
import { DeckRepository } from '../../src/backend/repository/deck.repository.ts';
import { DeckUsecase } from '../../src/backend/usecases/deck.usecase.ts';

function example(id: string) {
  const dir = id === 'studio' ? '../../examples/plugins/' : './fixtures/';
  return JSON.parse(readFileSync(new URL(dir + id + '.json', import.meta.url), 'utf8'));
}

test('SDK packages accept declared local connections and reject unsafe metadata', () => {
  const pack = readPackage(fileURLToPath(new URL('../../examples/plugins/obs/',import.meta.url)));
  assert.equal(pack.plugin.fields?.[0].default,4455);
  assert.equal(pack.plugin.locales?.ko['Start recording'],'녹화 시작');
  for (const origins of [['*'], ['ws://remote:4455'], ['https://host/path'], ['file:///']])
    assert.throws(() => parsePackage({...pack,plugin:{...pack.plugin,origins}}));
  assert.throws(() => parsePackage({...pack,icons:{StartRecord:'<script/>'}}));
  assert.throws(() => parsePackage({...pack,plugin:{...pack.plugin,actions:[{id:'a',label:'A',shortcut:'Ctrl+Bad'}]}}));
});

test('catalog starts empty and upgrades installed v1 plugins without exposing saved secrets', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'plugins-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const service = new PluginService(dir);
  assert.deepEqual(await service.configure({ op: 'list' }, []), { plugins: [], settings:{} });
  assert.equal(await service.run('obs.StartRecord'), 'pluginMissing');
  await assert.rejects(service.configure({ op: 'probe' }, []));
  writeFileSync(join(dir,'shortcuts.json'),JSON.stringify([example('discord'),example('obs')]));
  writeFileSync(join(dir,'obs.json'),JSON.stringify({port:4000,secret:'encrypted-fixture'}));
  const installed = new PluginService(dir);
  assert.equal(installed.find('discord.mute')?.action.shortcut,'Ctrl+Alt+Shift+M');
  const catalog = await installed.configure({op:'list'},[]);
  assert.doesNotMatch(JSON.stringify(catalog), /encrypted-fixture|export function onPress/);
  await assert.rejects(installed.configure({op:'settings',id:'obs',values:{port:0}},[]));
  await installed.configure({op:'settings',id:'obs',values:{port:4455}},[]);
  const restarted = new PluginService(dir);
  assert.deepEqual(restarted.find('obs.StopRecord')?.plugin.description, example('obs').description);
  assert.equal(restarted.find('obs.StopRecord')?.action.label, 'Stop recording');
  assert.match(readFileSync(join(dir,'shortcuts.json'),'utf8'),/encrypted-fixture/);
  await assert.rejects(restarted.configure({ op: 'remove', id: 'obs' }, ['obs.StartRecord']));
  for (const id of ['obs', 'discord']) await restarted.configure({ op: 'remove', id }, []);
  assert.equal(new PluginService(dir).find('discord.mute'), null);
});

test('shortcut packs validate reserved names, duplicate keys and executable input', () => {
  const sample = example('studio');
  const plugin = parsePlugin(sample);
  assert.equal(parsePlugin({ ...sample, description: undefined }).description, undefined);
  for (const description of ['text', null, { ko: '안내' }, { en: ' ' }, { en: 'Help', ko: 1 }, { en: 'x'.repeat(513) }])
    assert.throws(() => parsePlugin({ ...sample, description }));
  assert.equal(lookup([plugin], 'studio-scenes.camera')?.action.key, '1');
  assert.throws(() => parsePlugin({ ...sample, id: 'obs' }));
  assert.throws(() => parsePlugin({ ...sample, actions: [{ id: 'a', label: 'A', key: 'A;exit' }] }));
  assert.throws(() => parsePlugin({ ...sample, actions: [sample.actions[0], { ...sample.actions[1], key: '1' }] }));
});

test('saved plugin targets survive restart and only the saved action can run', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deck-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const installed = [parsePlugin(example('obs')), parsePlugin(example('discord'))];
  const calls: string[] = [];
  const create = () => new DeckUsecase(new DeckRepository(join(dir, 'buttons.json')), {
    pick: async () => null, check: () => 'pdf', run: async () => assert.fail(), control: async () => assert.fail(),
  }, {
    find: ref => lookup(installed, ref),
    run: async ref => { calls.push(ref); return 'pluginDone' as const; },
    configure: async () => assert.fail(),
  });
  const deck = create();
  await deck.handle('saveButtons', [{ id: 1, plugin: 'obs.StartRecord' }, { id: 7, plugin: 'discord.deafen' }]);
  await assert.rejects(deck.handle('saveButtons', [{ id: 1, plugin: 'obs.Unknown' }]));
  await assert.rejects(deck.handle('saveButtons', [{ id: 1, plugin: 'discord.mute', control: 'mute' }]));
  await create().handle('runButton', { id: 1, plugin: 'obs.StopRecord' });
  await create().handle('runButton', { id: 7 });
  assert.deepEqual(calls, ['obs.StartRecord', 'discord.deafen']);
});

test('calendar provides idle layouts without button actions', () => {
  const pack = readPackage(fileURLToPath(new URL('../../examples/plugins/calendar/',import.meta.url)));
  assert.deepEqual(pack.plugin.idle?.map(v => v.layout), ['month','date']);
  for (const idle of [[], [{layout:'invalid!',label:'Test'}], [pack.plugin.idle![0],pack.plugin.idle![0]]])
    assert.throws(() => parsePackage({...pack,plugin:{...pack.plugin,idle}}));
});
