import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controls, executionMessage } from '../../src/shared/deck.ts';
import { displays } from '../../src/shared/status.ts';
import { defaultLanguage, pluginDescription, pluginText, resolveLanguage, setLanguage, t } from '../../src/shared/language.ts';
import { ko } from '../../src/shared/locales/ko.ts';
import { en } from '../../src/shared/locales/en.ts';

test('language changes preserve button identifiers and interpolate values in the selected order', context => {
  context.after(() => { setLanguage(defaultLanguage); });
  assert.equal(resolveLanguage(null), 'en');
  assert.equal(resolveLanguage('invalid'), 'en');
  assert.equal(resolveLanguage('__proto__'), 'en');
  assert.equal(resolveLanguage('ko'), 'ko');
  const description = { en: 'Help', ko: '안내' };
  assert.equal(pluginDescription(description), 'Help');
  assert.equal(t('Settings'), 'Settings');
  const plugin = { id:'test', name:'Test', actions:[], locales:{ ko:{ 'Stop recording':'녹화 종료' } } };
  assert.equal(pluginText(plugin, 'Stop recording'), 'Stop recording');
  assert.equal(t('Page {0}', 2), 'Page 2');
  assert.equal(t('Run {0}', '카메라 $&'), 'Run 카메라 $&');
  assert.equal(t('constructor'), 'constructor');
  assert.equal(t('미번역'), '미번역');
  assert.equal(t(controls.louder), 'Volume up');
  assert.equal(controls.louder, 'Volume up');
  assert.equal(executionMessage({pluginMessage:description}), 'Help');
  for (const key of [...Object.values(controls), ...Object.values(displays)]) assert.ok(Object.hasOwn(ko, key));
  assert.deepEqual(Object.keys(ko).sort(), [...en].sort());
  for (const [key, value] of Object.entries(ko)) {
    assert.deepEqual(key.match(/\{\d+\}/g)?.sort(), value.match(/\{\d+\}/g)?.sort(), key);
  }
  assert.throws(() => setLanguage('__proto__'));
  assert.equal(t('Language'), 'Language');
  setLanguage(resolveLanguage('ko'));
  assert.equal(pluginDescription(description), '안내');
  assert.equal(pluginDescription({ en: 'Help' }), 'Help');
  assert.equal(t('Settings'), '설정');
  assert.equal(pluginText(plugin, 'Stop recording'), '녹화 종료');
  assert.equal(pluginText(plugin, 'Settings'), 'Settings');
  assert.equal(t(controls.louder), '음량 올리기');
  assert.equal(t('Unknown message'), 'Unknown message');
  assert.equal(t('Toggle mute'), '음소거 전환');
  assert.equal(executionMessage({pluginMessage:description}), '안내');
  assert.equal(t('Run {0}', 'Calculator'), 'Calculator 실행');
  assert.equal(t('Page {0}', 2), '2페이지');
});
