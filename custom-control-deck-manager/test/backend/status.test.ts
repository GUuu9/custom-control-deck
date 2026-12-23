import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaults, displayText, readingsPacket, loadStatus, statusPacket } from '../../src/shared/status.ts';
import { MonitorService } from '../../src/backend/services/monitor.service.ts';
import { networkTotals } from '../../src/backend/services/sensors.ts';
import { serialBatch } from '../../src/backend/services/windowsSerial.ts';

test('status preserves order, charging, units and unavailable values through the COM bridge', () => {
  const packet = statusPacket({ ...defaults, header: 2, items: ['down','battery','gpu'] },
    new Date(2026,11,21), { down: 12000000, battery: 0, charging: true });
  assert.deepEqual([...packet], [11,30,12,21,1,5,244,3,4,0,0,7,255,255]);
  const frame = [170,85,14,...packet,packet.reduce((sum,v) => sum^v,14)];
  assert.deepEqual([...Buffer.from(serialBatch(frame),'base64')], frame);
});

test('invalid settings cannot produce a blank display or request unknown sensors', () => {
  for (const change of [{ items: ['cpu','cpu'] }, { items: [], header: 3 }, { items: ['unknown'] },
    { interval: 0 }, { value: false, gauge: false }]) {
    assert.equal(loadStatus(JSON.stringify({ ...defaults, ...change })), defaults);
  }
  assert.throws(() => new MonitorService().read(['unknown']));
});

test('macOS interface counters exclude loopback and repeated IP rows', () => {
  const sample = networkTotals('en0 1500 <Link#2> aa:bb 1 0 200 3 0 400 0\nlo0 1500 <Link#1> 1 0 100 1 0 100 0\nen0 1500 10.0.0.0 10.0.0.2 1 0 200 3 0 400 0');
  assert.equal(sample?.down, 200);
  assert.equal(sample?.up, 400);
  assert.equal(networkTotals(''), undefined);
});

test('display readings fit one BLE write and pass the Windows bridge', () => {
  const data = { battery: 0, charging: true, down: 22000000 };
  const packet = readingsPacket(data, 0x1234);
  assert.equal(packet.length, 20);
  assert.deepEqual([...packet.slice(8,12)], [0,0,254,3]);
  assert.deepEqual([...packet.slice(16)], [255,255,52,18]);
  assert.equal(displayText('temperature', data, new Date()), '--');
  assert.equal(displayText('clock', data, new Date(2026,1,1,8,5)), '08:05');
  for (const body of [packet, Uint8Array.of(13,...Array(18).fill(0))]) {
    const frame = [170,85,body.length,...body,body.reduce((sum,v) => sum^v,body.length)];
    assert.deepEqual([...Buffer.from(serialBatch(frame),'base64')], frame);
  }
});
