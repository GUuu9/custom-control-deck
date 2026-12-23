import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { installedProfile, profileFile } from '../../src/backend/core/profile.ts';

test('existing profiles survive rebranding without overwriting newer files', t => {
  const root = mkdtempSync(join(tmpdir(), 'ccd-profile-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const current = join(root, 'Custom Control Deck Manager');
  const old = join(root, 'CrowDeck Manager');
  assert.equal(installedProfile(root, current), current);
  mkdirSync(old);
  assert.equal(installedProfile(root, current), old);
  for (const suffix of ['', '-ble', '-port'] as const) {
    const previous = join(old, 'crowdeck' + suffix + '.json');
    const file = join(old, 'custom-control-deck' + suffix + '.json');
    assert.equal(profileFile(old, suffix), file);
    writeFileSync(previous, '{}');
    assert.equal(profileFile(old, suffix), previous);
    writeFileSync(file, '{}');
    assert.equal(profileFile(old, suffix), file);
  }
  mkdirSync(join(current, 'Local Storage'), { recursive: true });
  assert.equal(installedProfile(root, current), current);
});
