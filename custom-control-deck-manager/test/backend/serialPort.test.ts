import { portDiagnostic, serialBatch } from '../../src/backend/services/windowsSerial.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { permitsPort, portKey, savedPortId } from '../../src/backend/core/serialPort.ts';

test('USB reconnect uses saved identity and rejects missing or ambiguous matches', () => {
  const port = { portId: 'old', portName: 'COM4', serialNumber: 'device1', vendorId: '1', productId: '2' };
  const key = portKey(port);
  const moved = { ...port, portId: 'new', portName: 'COM7' };
  const other = { ...port, serialNumber: 'device2' };
  assert.equal(savedPortId([other, moved], key), 'new');
  assert.equal(savedPortId([other], key), '');
  assert.equal(savedPortId([port, moved], key), '');
  assert.equal(savedPortId([], key), '');
  assert.equal(savedPortId([port], ''), '');
});

test('a manually chosen COM port is allowed before the first successful sync', () => {
  const selected = { portId: 'new', portName: 'COM8', deviceInstanceId: 'usb-device' };
  const previous = { portId: 'old', portName: 'COM4', deviceInstanceId: 'previous' };
  assert.equal(permitsPort(selected, undefined, ''), false);
  assert.equal(permitsPort(selected, selected, ''), true);
  assert.equal(permitsPort(selected, selected, portKey(previous)), true);
  assert.equal(permitsPort(previous, selected, portKey(previous)), false);
  assert.equal(permitsPort({ ...selected, portName: 'COM2' }, selected, ''), false);
  assert.equal(permitsPort(previous, undefined, portKey(previous)), true);
});

test('Windows serial errors identify access, port and driver failures', () => {
  assert.match(portDiagnostic('COM8', 'denied'), /Windows denied access/);
  assert.match(portDiagnostic('COM8', 'missing'), /Port not found/);
  assert.match(portDiagnostic('COM8', 'io-8007001F CH340 3.5.2019.1'), /CH340 3.5.2019.1.*8007001F/);
});

test('Windows serial permits empty reads and intact Custom Control Deck frame batches only', () => {
  const packet = [0xaa, 0x55, 5, 5, 0, 1, 2, 0, 3];
  const batch = [...packet, ...packet];
  assert.equal(serialBatch([]), '');
  const feedback = [0xaa,0x55,4,17,2,23,80,4^17^2^23^80];
  assert.deepEqual([...Buffer.from(serialBatch(feedback), 'base64')], feedback);
  const pages = [0xaa,0x55,2,15,2,15];
  assert.deepEqual([...Buffer.from(serialBatch(pages), 'base64')], pages);
  const capacity = [0xaa,0x55,2,18,11,2^18^11];
  assert.deepEqual([...Buffer.from(serialBatch(capacity), 'base64')], capacity);
  const brightness = [0xaa,0x55,3,12,55,4,3^12^55^4];
  assert.deepEqual([...Buffer.from(serialBatch(brightness), 'base64')], brightness);
  const resetFont = [0xaa, 0x55, 7, 9, 0, 0, 0, 0, 0, 0, 14];
  assert.deepEqual([...Buffer.from(serialBatch(resetFont), 'base64')], resetFont);
  const layout = [0xaa, 0x55, 2, 8, 7, 13];
  assert.deepEqual([...Buffer.from(serialBatch(layout), 'base64')], layout);
  assert.deepEqual([...Buffer.from(serialBatch(batch), 'base64')], batch);
  assert.throws(() => serialBatch(batch.slice(0, -1)));
  assert.throws(() => serialBatch([...packet.slice(0, -1), 4]));
  assert.throws(() => serialBatch([256]));
  assert.throws(() => serialBatch('COM6'));
});
