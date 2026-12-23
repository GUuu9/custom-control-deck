// Order defines the one-based IDs in firmware packet 11. Append new metrics at the end.
export const names = {
  cpu: 'CPU usage', ram: 'RAM usage', disk: 'Disk usage', battery: 'Battery',
  down: 'Download', up: 'Upload', gpu: 'GPU usage', temperature: 'CPU temperature',
};
export type Metric = keyof typeof names;
export type Readings = Partial<Record<Metric, number>> & { charging?: boolean };
export const keys = Object.keys(names) as Metric[];
export type Status = { header: number; items: Metric[]; interval: number; gauge: boolean; value: boolean };
export const defaults: Status = { header: 0, items: ['cpu','ram'], interval: 2, gauge: true, value: true };

export function loadStatus(raw: string | null): Status {
  if (raw) try {
    const s = JSON.parse(raw);
    if ([0,1,2,3].includes(s.header) && [1,2,5].includes(s.interval)
      && typeof s.gauge === 'boolean' && typeof s.value === 'boolean' && (s.gauge || s.value)
      && Array.isArray(s.items) && s.items.length <= 3 && (s.items.length || s.header !== 3)
      && new Set(s.items).size === s.items.length && s.items.every((key: Metric) => keys.includes(key))) return s;
  } catch { /* Ignore corrupt local settings. */ }
  return defaults;
}

// Packet 11. Network samples are bytes/s. Codes 1000+ carry whole MB/s.
export function statusPacket(s: Status, now: Date, data: Readings = {}) {
  const packet = new Uint8Array(14);
  packet.set([11, s.header | (s.gauge ? 4 : 0) | (s.value ? 8 : 0) | (data.charging ? 16 : 0),
    now.getMonth()+1, now.getDate(), now.getDay()]);
  s.items.forEach((key, i) => {
    const v = metricCode(key, data);
    packet.set([keys.indexOf(key)+1, v & 255, v >> 8], 5+i*3);
  });
  return packet;
}

export const displays = { clock: 'Current time', ...names };
export type Display = keyof typeof displays;
export function checkDisplay(value: unknown): asserts value is Display {
  if (typeof value !== 'string' || !Object.hasOwn(displays, value)) throw Error('Invalid display');
}

export function metricCode(key: Metric, data: Readings) {
  const sample = data[key];
  if (sample === undefined || !Number.isFinite(sample) || sample < 0) return 65535;
  if (key === 'down' || key === 'up') {
    return sample < 1e6 ? Math.floor(sample/1000) : 1000 + Math.min(999, Math.round(sample/1e6));
  }
  return Math.min(key === 'temperature' ? 999 : 100, Math.round(sample));
}

export function displayText(key: Display, data: Readings, now: Date) {
  if (key === 'clock') return now.toTimeString().slice(0,5);
  const value = metricCode(key, data);
  if (value === 65535) return '--';
  if (key === 'down' || key === 'up') return value >= 1000 ? (value-1000)+' M' : value+' K';
  return value + (key === 'temperature' ? '°C' : '%');
}

export function readingsPacket(data: Readings, accent: number) {
  const packet = new Uint8Array(20);
  packet.set([14, data.charging ? 1 : 0]);
  const view = new DataView(packet.buffer);
  keys.forEach((key, i) => view.setUint16(2+i*2, metricCode(key, data), true));
  view.setUint16(18, accent, true);
  return packet;
}
