import { models, modelError, selectedModel } from '../../src/frontend/utils/models.ts';
import { fontAlpha, fontBytes } from '../../src/frontend/utils/clockFont.ts';
import { openWindowsPort } from '../../src/frontend/utils/windowsPort.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buttonColors, hexColor, parsePalette, rgb565 } from '../../src/frontend/utils/theme.ts';
import { controlIcon, pluginIcon } from '../../src/frontend/utils/controlIcon.ts';
import { activePages, buttonCount, pageLimit, controls, type Control } from '../../src/shared/deck.ts';
import { encodeIcon, iconPackets, iconSize } from '../../src/frontend/utils/icon.ts';
import { levelMap, displayMap, iconFor, validBroadcastName, fingerprint, colorPacket, createSerialParser, encodeSerialFrame, parseButton, Radio, SerialLink } from '../../src/frontend/utils/radio.ts';

test('pages start at one, retain saved empty pages and never hide existing buttons', () => {
  assert.equal(activePages(0, []), 1);
  assert.equal(pageLimit(15, 45), 3);
  assert.equal(pageLimit(15, 34), 2);
  assert.equal(pageLimit(6, 11), 1);
  assert.equal(activePages(1, [{ id: 45, file: 'x' }], 15, 45), 3);
  assert.equal(activePages(1, [{ id: 45, file: 'x' }], 15, 34), 1);
  assert.equal(activePages(2, []), 2);
  assert.equal(activePages(4, []), 1);
  assert.equal(activePages(1, [{ id: 6, file: 'a' }]), 1);
  assert.equal(activePages(NaN, [{ id: 7, file: 'b' }]), 2);
  assert.equal(activePages(1, [{ id: 13, file: 'c' }]), 3);
});

test('BLE button rejects duplicates, bad slots and versions, accepts counter rollover', () => {
  const view = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer);
  assert.deepEqual(parseButton(view(1,45,1),0), { id:45, sequence:1 });
  assert.deepEqual(parseButton(view(1,18,1),0), { id:18, sequence:1 });
  assert.deepEqual(parseButton(view(1,6,0),255), { id:6, sequence:0 });
  for (const frame of [[1,6,0], [1,0,1], [1,buttonCount+1,1], [2,1,1], [1,1], [1,1,1,1]]) {
    assert.equal(parseButton(view(...frame),0), null);
  }
});


test('only supported model IDs can be selected, with compatibility for older firmware', () => {
  assert.equal(selectedModel(null), undefined);
  assert.equal(selectedModel('0'), undefined);
  assert.equal(selectedModel('99'), undefined);
  for (const model of models) {
    assert.equal(selectedModel(String(model.id)), model);
    assert.equal(modelError(model, 0), '');
    assert.equal(modelError(model, model.id), '');
    assert.ok(modelError(model, 99));
    for (const other of models) if (model.id !== other.id) {
      assert.ok(modelError(model, other.id).includes(other.name));
    }
  }
});

test('requires verification before subscribing, removes notifications when closed', async () => {
  let subscriptions = 0, checks = 0;
  const input = Object.assign(new EventTarget(), {
    value: new DataView(Uint8Array.of(1, 2, 7).buffer),
    readValue: async () => new DataView(new TextEncoder().encode('123456').buffer),
    startNotifications: async () => { subscriptions++; return input; },
    writeValueWithResponse: async (bytes: Uint8Array) => {
      if (bytes[0] !== 5) return;
      checks++;
      const reply = new Uint8Array(13);
      reply.set(bytes.subarray(0, 4));
      reply.set([1, 64], 4);
      reply[8] = 2;
      input.value = new DataView(reply.buffer);
      input.dispatchEvent(new Event('characteristicvaluechanged'));
    },
  });
  const device = Object.assign(new EventTarget(), {
    gatt: {
      connected: true, connect: async () => {}, disconnect: () => {},
      getPrimaryService: async () => ({ getCharacteristic: async () => input }),
    },
  });
  const calls: number[] = [];
  const press = (id: number) => { calls.push(id); };
  const radio = new Radio(device);
  const rejected = new Radio(device);
  await assert.rejects(rejected.connect(async () => false, press, () => {}));
  rejected.close();
  assert.equal(subscriptions, 0);
  await radio.connect(async code => code === '123456', press, () => {});
  assert.equal(subscriptions, 1);
  assert.ok(radio.retry());
  const send = () => input.dispatchEvent(new Event('characteristicvaluechanged'));
  send(); send();
  assert.equal(await radio.identify(Uint8Array.of(1, 0, 0, 0, 0, 0, 15)), 2);
  assert.equal(checks, 1);
  checks = 0;
  await assert.rejects(radio.sync([], Uint8Array.of(1, 0, 0, 0, 0, 0, 15)), /Button 1 verification failed/);
  assert.equal(checks, 3);
  assert.equal(radio.matches([]), false);
  radio.close();
  input.value = new DataView(Uint8Array.of(1, 2, 8).buffer);
  send();
  assert.deepEqual(calls, [2]);
});

test('serial framing ignores debug text, rejects bad checksums, and parses split chunks', () => {
  const received: Uint8Array[] = [];
  const parse = createSerialParser(bytes => received.push(bytes));
  const valid = encodeSerialFrame(Uint8Array.of(1, 3, 42));
  const bad = Uint8Array.from(valid);
  bad[bad.length - 1] ^= 0xff;
  const noise = new TextEncoder().encode('Custom Control Deck / BLE & USB Serial ready\r\n');
  parse(noise);
  parse(bad);
  parse(valid.slice(0, 3));
  parse(valid.slice(3));
  assert.equal(received.length, 1);
  assert.deepEqual(Array.from(received[0]), [1, 3, 42]);
});

test('SerialLink reads button events, writes framed status, and stops on close', async () => {
  const written: Uint8Array[] = [];
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const readable = new ReadableStream<Uint8Array>({
    start(c) { controller = c; },
  });
  const icon = new Uint8Array(3200);
  let staged = false;
  let dropIcon = true;
  let dropFont = true;
  let rejectCanvas = true;
  const receivedFont = new Uint8Array(fontBytes);
  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      written.push(chunk);
      const [kind, slot, part, high, clear] = chunk.subarray(3);
      if (kind === 19) {
        if (chunk[2] === 20) return;
        const accepted = part === 0 || !rejectCanvas;
        if (part === 1) rejectCanvas = false;
        controller.enqueue(encodeSerialFrame(Uint8Array.of(19,slot,part,Number(accepted))));
        return;
      }
      if (kind === 18 && chunk[2] === 2) {
        controller.enqueue(encodeSerialFrame(Uint8Array.of(18, slot, 45)));
        return;
      }
      if (kind === 18 || (kind === 15 && chunk[2] === 7)) {
        controller.enqueue(encodeSerialFrame(chunk.slice(3,-1)));
        return;
      }
      if (kind === 10) {
        const offset = (slot | part << 8)*16;
        if (offset === 16 && dropFont) { dropFont = false; return; }
        receivedFont.set(chunk.subarray(6, 6+Math.min(16, fontBytes-offset)), offset);
        return;
      }
      if (kind === 9) {
        const hash = new DataView(chunk.buffer, chunk.byteOffset).getUint32(6, true);
        const status = part === 1 ? 1 : part === 0 || fingerprint(receivedFont) === hash ? 2 : 0;
        controller.enqueue(encodeSerialFrame(Uint8Array.of(9, slot, status)));
        return;
      }
      if (kind === 6) {
        controller.enqueue(encodeSerialFrame(chunk.slice(3, -1)));
        return;
      }
      if (kind === 7 && dropIcon && part === 0) { dropIcon = false; return; }
      if (kind === 7 && staged) {
        const pattern = chunk.subarray(7, -1);
        for (let i=0; i<high*16; i++) icon[part*16+i] = pattern[i%pattern.length];
      } else if (kind === 7) icon.set(chunk.subarray(6, -1), part * 16);
      if (kind === 5 && chunk[2] === 9) {
        assert.equal(new DataView(chunk.buffer, chunk.byteOffset).getUint32(8, true), fingerprint(icon));
      }
      if (kind !== 5) return;
      if (clear) icon.fill(0);
      const reply = new Uint8Array(13);
      reply.set([5, slot, part, high, clear ? 0 : 1, 64, 1, staged ? 224 : 0, 3]);
      const view = new DataView(reply.buffer);
      view.setUint32(9, clear ? 0 : fingerprint(icon), true);
      controller.enqueue(encodeSerialFrame(reply));
    },
  });
  let closed = false;
  const port = Object.assign(new EventTarget(), {
    open: async () => {},
    close: async () => { closed = true; },
    setSignals: async () => {},
    readable,
    writable,
  });
  const calls: number[] = [];
  const link = new SerialLink(port);
  await link.connect(async () => false, id => calls.push(id), () => {});
  controller.enqueue(encodeSerialFrame(Uint8Array.of(1, 4, 1)));
  controller.enqueue(encodeSerialFrame(Uint8Array.of(1, 4, 1)));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(calls, [4]);
  assert.equal(await link.identify(Uint8Array.of(1, 10, 20, 9, 30, 0, 15)), 3);
  assert.equal(written.length, 2);
  await link.sync([], Uint8Array.of(1, 10, 20, 9, 30, 0, 15));
  assert.equal(written.length, 21);
  assert.deepEqual(Array.from(written[1].slice(3, 5)), [5, 0]);
  assert.equal(written[1][7], 0);
  assert.ok(written.slice(3).every(frame => frame[3] === 5 && frame[7] === 1));
  assert.deepEqual(Array.from(written[0]), Array.from(encodeSerialFrame(Uint8Array.of(1, 10, 20, 9, 30, 0, 15))));
  assert.equal(await link.broadcastName('작업실'), '작업실');
  assert.equal(await link.broadcastName('Custom Control Deck'), 'Custom Control Deck');
  assert.equal(written.at(-1)![2], 3);
  await assert.rejects(link.broadcastName('가나다라마바사'));
  const state = Uint8Array.of(1, 10, 20, 9, 30, 0, 15);
  const buttons = [1, 18].map(id => ({ id, file: '', icon: 'red' }));
  Object.assign(globalThis, {
    Image: class {
      onload!: () => void;
      set src(_url: string) { this.onload(); }
    },
    document: { createElement: () => ({ getContext: () => ({
      fillRect() {}, drawImage() {},
      getImageData: () => ({ data: Uint8ClampedArray.from({ length: 64*64*4 }, (_, i) => i%4 === 0 || i%4 === 3 ? 255 : 0) }),
    }) }) },
  });
  try {
    written.length = 0;
    await link.sync(buttons, state);
    assert.ok(link.matches(buttons));
    assert.equal(written.filter(frame => frame[3] === 7 && frame[4] === 0).length, 400);
    assert.equal(written.filter(frame => frame[3] === 7 && frame[4] === 17).length, 200);
    assert.equal(written.filter(frame => frame[3] === 3).length, 0);
    assert.deepEqual(Array.from(written[1].slice(3, 8)), [7, 0, 0, 0, 0xf8]);
    written.length = 0;
    await link.sync([{ ...buttons[0], file: 'new' }, buttons[1]], state);
    assert.equal(written.length, 1);
    assert.deepEqual(written[0], encodeSerialFrame(state));
    for (let layout = 0; layout < 8; layout++) {
      written.length = 0;
      await link.sync(buttons, state, { button: '#000080', background: '#000000', layout });
      assert.deepEqual(written[1], encodeSerialFrame(Uint8Array.of(8, layout)));
      assert.equal(written.length, layout === 0 ? 3 : 2);
    }
    for (const [brightness, sensitivity] of [[10,1],[55,3],[100,5]]) {
      written.length = 0;
      await link.sync(buttons, state, { button: '#000080', background: '#000000', brightness, sensitivity });
      assert.deepEqual(written[1], encodeSerialFrame(Uint8Array.of(12, brightness, sensitivity)));
    }
    const font = new Uint8Array(fontBytes).fill(0xe4);
    assert.deepEqual([0,1,2,3].map(i => fontAlpha(font, i)), [0,5,10,15]);
    const colors = { button: '#000080', background: '#000000', font };
    written.length = 0;
    await link.sync(buttons, state, colors);
    assert.equal(written.filter(packet => packet[3] === 10).length, 2*Math.ceil(fontBytes/16));
    assert.deepEqual(receivedFont, font);
    written.length = 0;
    await link.sync(buttons, state, colors);
    assert.deepEqual(written.map(packet => packet[3]), [1]);
    await link.sync(buttons, state, { ...colors, font: null });
    assert.equal(written.at(-1)![3], 9);
    assert.equal(written.at(-1)![5], 0);
    const first = buttons.slice(0,1);
    const one = { button: '#000080', background: '#000000', pageCount: 1 };
    await link.sync(first, state, one);
    assert.ok(link.matches(first, 1));
    assert.ok(!link.matches(first, 2));
    written.length = 0;
    await link.sync(first, state, { ...one, pageCount: 2 });
    assert.deepEqual(written[1], encodeSerialFrame(Uint8Array.of(15, 2)));
    assert.deepEqual(written.filter(p => p[3] === 5).map(p => p[4]), [6,7,8,9,10,11]);
    assert.ok(link.matches(first, 2));
    staged = true;
    await link.identify(state);
    assert.equal(link.capacity, 45);
    const grid = models[2].landscape;
    written.length = 0;
    const mapped = [{ ...first[0], icon: 'another', control: 'volume' as const }, { id: 45, file: '', display: 'clock' as const }];
    const options = { ...one, grid, readings: new Uint8Array(20) };
    options.readings[0] = 14;
    await link.sync(mapped, state, options);
    assert.deepEqual([...written[1].slice(3,9)], [15,3,0,5,3,87]);
    assert.ok(link.matches(mapped, 3, grid));
    assert.ok(!link.matches(mapped, 3));
    assert.equal(written.filter(p => p[3] === 7).length, 2);
    assert.ok(written.some(p => p[3] === 5 && p[2] === 9));
    for (const kind of [13,16]) {
      const parts = written.filter(p => p[3] === 18 && p[4] === kind);
      assert.deepEqual(parts.map(p => [p[5], p[2]]), [[0,20],[16,20],[32,17]]);
      if (kind === 13) assert.equal(parts[2][18], 9);
    }
    written.length = 0;
    await link.sync(mapped, state, options);
    assert.deepEqual(written.map(p => p[3]), [1]);
    const canvas = { key:'sample.view', pixels:new Uint8Array(4800), interactive:false,
      status:(message: string) => assert.equal(message,''), gesture:() => {} };
    const screen = state.slice();
    screen[5] = 3;
    canvas.pixels[4799] = 1;
    written.length = 0;
    await link.sync(mapped,screen,{...options,canvas});
    const fragments = () => written.filter(p => p[3] === 19 && p[2] === 20);
    assert.deepEqual(fragments().map(p => p[5]+256*p[6]),[299,299]);
    written.length = 0;
    await link.sync(mapped,screen,{...options,canvas});
    assert.equal(fragments().length,0);
    const pixels = canvas.pixels.slice();
    pixels[0] = 9;
    await link.sync(mapped,screen,{...options,canvas:{...canvas,pixels}});
    assert.deepEqual(fragments().map(p => p[5]+256*p[6]),[0]);
  } finally {
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'Image');
  }
  link.close();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.throws(() => controller.enqueue(encodeSerialFrame(Uint8Array.of(1, 5, 2))));
  assert.deepEqual(calls, [4]);
  assert.equal(closed, true);
});

test('button and background use little-endian RGB565 with reserved white', () => {
  const packet = colorPacket({ button: '#ff0000', background: '#0000ff' });
  assert.deepEqual([...packet], [4, 0, 248, 255, 255, 31, 0]);
});

test('BLE permission lookup requires the saved device ID', async t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'navigator', old);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    bluetooth: { getDevices: async () => [{ id: 'other' }, { id: 'saved' }] },
  } });
  assert.equal(await Radio.remembered('unknown'), null);
  assert.equal((await Radio.remembered('saved'))?.deviceId, 'saved');
});

test('BLE name fits one UTF-8 packet', () => {
  assert.ok(validBroadcastName('가나다라마바'));
  assert.ok(validBroadcastName('Desk 1'));
  assert.ok(validBroadcastName('Custom Control Deck'));
  for (const name of ['', ' ', ' test', 'abc\0', '가나다라마바사', 'x'.repeat(19)]) {
    assert.equal(validBroadcastName(name), false);
  }
});

test('standby theme leaves the default packet compatible and appends one byte for an alternate palette', () => {
  const colors = { button: '#000080', background: '#000000' };
  const base = colorPacket(colors);
  assert.equal(base.length, 7);
  assert.deepEqual([...colorPacket({ ...colors, theme: 2 })], [...base, 2]);
});

test('all 64 palette entries round-trip through the 200 icon frames', () => {
  const pixels = new Uint8ClampedArray(64*64*4);
  for (let i = 0; i < 4096; i++) pixels.set([0, (i%64)*4, 0, 255], i*4);
  const encoded = encodeIcon(pixels);
  assert.equal(encoded.length, 3200);
  const palette = new DataView(encoded.buffer);
  for (let i = 0; i < 4096; i++) {
    const p = 128 + Math.floor(i/4)*3;
    const bits = encoded[p]*65536 + encoded[p+1]*256 + encoded[p+2];
    const index = (bits >> (18 - 6*(i%4))) & 63;
    assert.equal(palette.getUint16(index*2, true), (i%64)*32);
  }
});

test('Material controls keep distinct 64px shapes across dashboard themes', () => {
  const shapes = new Set<string>();
  for (const key of Object.keys(controls) as Control[]) {
    const icons = [0, 1, 2].map(theme => decodeURIComponent(controlIcon(key, buttonColors(theme))));
    assert.equal(new Set(icons).size, 3);
    const paths = icons.map(svg => {
      assert.ok(svg.includes(`width="${iconSize}" height="${iconSize}"`));
      assert.match(svg, /preserveAspectRatio="xMidYMid meet"/);
      const [x,y,w,h] = svg.match(/viewBox="([^"]+)"/)![1].split(' ').map(Number);
      assert.ok(x > 0 && y > 0 && w > 0 && h > 0 && x+w <= 24 && y+h <= 24);
      if (key === 'quieter') assert.deepEqual([x,y,w,h], [5,5.4,13.5,13.2]);
      assert.equal(svg.match(/<g fill="#[0-9a-f]{6}"/gi)?.length, 1);
      assert.match(svg, /<path d="/);
      return svg.replace(/#[0-9a-f]{6}/gi, '#theme');
    });
    assert.equal(new Set(paths).size, 1);
    shapes.add(paths[0]);
  }
  assert.equal(shapes.size, Object.keys(controls).length);
});

test('custom theme restores seven RGB565 colors and fits a single BLE packet', () => {
  const theme = [0x1234, 0xabcd, 0x7890, 0x2345, 0xf800, 0x07e0, 0x001f];
  assert.deepEqual(parsePalette(theme.join(',')), theme);
  assert.equal(parsePalette('1,2,3,4,5,6,65536'), undefined);
  assert.equal(parsePalette('1,2,3,,5,6,7'), undefined);
  assert.deepEqual(theme.map(hexColor).map(rgb565), theme);
  assert.deepEqual([...colorPacket({ button: '#ffffff', background: '#000000', theme })],
    [4,255,255,31,0,0,0,3,52,18,205,171,144,120,69,35,0,248,224,7]);
  assert.match(decodeURIComponent(controlIcon('mute', buttonColors(theme))), /#ff0000/);
});

test('button screens use the theme card, lower background, and flat icon accent', () => {
  const colors = buttonColors([0, 31, 65535, 0, 63488, 0, 0]);
  assert.deepEqual(colors, { button: '#ffffff', background: '#0000ff', accent: '#ff0000' });
  const icon = controlIcon('mute', { ...colors, accent: '#abcdef' });
  assert.match(decodeURIComponent(icon), /#abcdef/);
  for (const visual of [undefined, { path:'M0 0H24V24Z' }]) {
    const svg = decodeURIComponent(pluginIcon('custom.action', colors, visual));
    if (visual) assert.ok(svg.includes(visual.path));
    assert.equal(svg.match(/fill="#ff0000"/g)?.length, 1);
    assert.doesNotMatch(svg, /translate\(0 \.6\)|filter=|gradient/i);
  }
  assert.match(decodeURIComponent(pluginIcon('custom.action',colors,{color:'#ffc048'})), /#ffc048/);
  assert.equal(colors.accent, '#ff0000');
});

test('a transient port open error retries and the reader unlocks before closing', async () => {
  let attempts = 0;
  const readable = new ReadableStream<Uint8Array>();
  let unlocked = false;
  const link = new SerialLink({
    readable, writable: new WritableStream<Uint8Array>(),
    async open() {
      if (++attempts === 1) throw new DOMException('busy', 'NetworkError');
    },
    async close() { unlocked = !readable.locked; },
  });
  await link.connect(async () => false, () => {}, () => {});
  assert.equal(attempts, 2);
  link.close();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(unlocked);
});

test('serial access denial reports the open stage without retrying', async () => {
  let attempts = 0;
  const link = new SerialLink({
    readable: null, writable: null,
    async open() { attempts++; throw new DOMException('denied', 'SecurityError'); },
    async close() {},
  });
  await assert.rejects(link.connect(async () => false, () => {}, () => {}), /USB port open failed .*SecurityError/);
  assert.equal(attempts, 1);
});

test('Windows fallback keeps the open port for board verification, sync and button events', async () => {
  let opened = 0;
  let verified = 0;
  const events: number[] = [];
  const link = new SerialLink({
    readable: null, writable: null,
    async open() { throw new DOMException('Web Serial failed', 'NetworkError'); },
    async close() {},
  }, () => openWindowsPort({
    async get(path, _signal, data) {
      if (path === '/open-serial') { opened++; return true; }
      assert.equal(path, '/exchange-serial');
      const frame = data as number[];
      if (frame[3] !== 5) return [];
      const reply = new Uint8Array(13);
      reply.set([5, frame[4], frame[5], frame[6], 0, 64]);
      verified++;
      return [...encodeSerialFrame(reply), ...encodeSerialFrame(Uint8Array.of(1, 4, 1))];
    },
  }));
  try {
    await link.connect(async () => false, id => events.push(id), () => {});
    await link.sync([], Uint8Array.of(1, 0, 0, 12, 0, 0, 15));
    assert.equal(opened, 1);
    assert.equal(verified, 19);
    assert.ok(link.matches([]));
    assert.deepEqual(events, [4]);
  } finally { link.close(); }
});

test('display map uses all pages and clears stale slots without a fallback icon', () => {
  const clock = { id: 1, file: 'Current time', display: 'clock' } as const;
  assert.equal(iconFor(clock), '');
  assert.equal(iconFor({ ...clock,customIcon:'chosen' }), 'chosen');
  assert.equal(iconFor({ id:2,file:'Mute',control:'mute',icon:'theme',customIcon:'chosen' }), 'chosen');
  const packet = displayMap([clock, { id: 18, file: 'CPU temperature', display: 'temperature' }]);
  assert.equal(packet.length, 19);
  assert.equal(packet[0], 13);
  assert.equal(packet[1], 9);
  assert.equal(packet[18], 8);
  assert.ok(displayMap([]).slice(1).every(v => v === 0));
});

test('slider modes and device events distinguish queries from values', () => {
  const modes = levelMap([{ id: 1, file: '', control: 'volume' }, { id: 2, file: '', control: 'brightness' },
    { id: 3, file: '', control: 'quieter' }, { id: 4, file: '', control: 'brighter' }]);
  assert.deepEqual([...modes.slice(0, 6)], [16, 1, 2, 3, 4, 0]);
  const parse = (...frame: number[]) => parseButton(new DataView(Uint8Array.from(frame).buffer), 1);
  assert.equal(parse(16, 1, 2, 1, 255)?.request?.level, null);
  assert.equal(parse(16, 1, 2, 1, 0)?.request?.level, 0);
  assert.equal(parse(16, 18, 0, 2, 100)?.request?.level, 100);
  for (const frame of [[16,1,1,1,55], [16,1,2,1,101], [16,1,2,2,0], [16,1,2,3,50], [16,1,2]]) {
    assert.equal(parse(...frame), null);
  }
});


test('compressed icon packets preserve all packed bytes and respect the BLE limit', () => {
  const data = new Uint8Array(3200);
  data[1] = 248;
  assert.equal([...iconPackets(17, data, false)].length, 200);
  assert.equal([...iconPackets(17, data, true)].length, 2);
  for (let i=0; i<data.length; i++) data[i] = i < 1200 ? i%3 : i < 2400 ? i%16 : i%251;
  const decoded = new Uint8Array(data.length);
  let offset = 0;
  for (const packet of iconPackets(17, data, true)) {
    assert.ok(packet.length === 7 || packet.length === 20);
    assert.deepEqual([...packet.slice(0,3)], [7,17,offset/16]);
    for (let i=0; i<16*packet[3]; i++) decoded[offset++] = packet[4+i%(packet.length-4)];
  }
  assert.equal(offset, data.length);
  assert.deepEqual(decoded, data);
});
