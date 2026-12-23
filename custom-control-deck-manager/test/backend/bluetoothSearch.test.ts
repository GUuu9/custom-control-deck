import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BluetoothSearch } from '../../src/backend/core/bluetoothSearch.ts';

test('BLE discovery keeps late devices with the same name and resets between scans', () => {
  const scan = new BluetoothSearch();
  const first = { deviceName: 'Custom Control Deck', deviceId: 'first' };
  const second = { deviceName: 'Custom Control Deck', deviceId: 'second' };
  const results: string[] = [];
  const done = (id: string) => results.push(id);
  try {
    scan.update([first], done);
    scan.update([second], done);
    scan.update([first], done);
    scan.update([{ ...second, deviceName: '작업실' }], done);
    assert.deepEqual(scan.devices, [{ id: 'first', name: 'Custom Control Deck' }, { id: 'second', name: '작업실' }]);
    assert.throws(() => scan.choose('other'));
    scan.choose('second');
    assert.equal(scan.selected, 'second');
    scan.update([first], done);
    assert.throws(() => scan.choose('second'));
    scan.cancel();
    assert.deepEqual(results, ['second', '']);
    assert.deepEqual(scan.devices, []);
  } finally { scan.cancel(); }
});

test('automatic BLE discovery waits for the saved ID even after a name change', () => {
  const scan = new BluetoothSearch();
  const chosen: string[] = [];
  const done = (id: string) => chosen.push(id);
  try {
    scan.update([{ deviceId: 'other', deviceName: 'Custom Control Deck' }], done);
    assert.equal(scan.chooseSaved('saved'), false);
    assert.deepEqual(chosen, []);
    scan.update([{ deviceId: 'saved', deviceName: '작업실' }], done);
    assert.equal(scan.chooseSaved('saved'), true);
    assert.deepEqual(chosen, ['saved']);
    assert.equal(scan.chooseSaved('saved'), false);
  } finally { scan.cancel(); }
});
