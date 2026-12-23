import { colonOffset, fontAlpha } from './clockFont.ts';
import type { Theme } from './theme.ts';
import { art, marks, strips, themes } from './dashboardArt.ts';

function blend(a: number, fg: number, bg: number) {
  return ((((fg & 0xf81f) * a + (bg & 0xf81f) * (32 - a)) >> 5) & 0xf81f)
    | ((((fg & 0x7e0) * a + (bg & 0x7e0) * (32 - a)) >> 5) & 0x7e0);
}

// Same RGB565 scanlines and glyph offsets as custom-control-deck-firmware/src/dashboard.h.
export function dashboard(mode: number, theme: Theme, time: Date, status: Uint8Array, portrait = false, font?: Uint8Array) {
  const width = portrait ? 240 : 320, height = portrait ? 320 : 240;
  const flags = mode === 0 ? status[1] : 12, header = flags & 3;
  const count = status[11] ? 3 : status[8] ? 2 : status[5] ? 1 : 0;
  const center = width/2, bar = width - (flags & 8 ? 176 : 110);
  const compact = count === 3 && header !== 3 && !portrait;
  const h = compact ? 46 : 60, gap = compact ? 5 : 7;
  const lead = header === 3 ? 0 : 72 + (count ? compact ? 6 : 13 : 0);
  const image = new ImageData(width, height);
  const c = typeof theme === 'number' ? themes[theme] : theme;
  const bayer = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
  const row = new Uint16Array(width);
  const hours = time.getHours();
  const left = header === 2 ? status[2] : header === 1 ? (hours+11)%12+1 : hours;
  const right = header === 2 ? status[3] : time.getMinutes();
  const digits = [Math.floor(left/10), left%10, Math.floor(right/10), right%10];
  const top = mode === 0 ? Math.trunc((240-lead-count*h-Math.max(0,count-1)*gap)/2) : 78;
  function mark(id: number, x: number, dy: number, scale: number, bits: number) {
    if (dy < 0 || dy >= 5*scale) return;
    for (let i=0; i<bits; i++) if (marks[id][Math.floor(dy/scale)] & (1<<i))
      span(x+(bits-1-i)*scale, scale, c[6]);
  }
  function span(x: number, width: number, color: number) {
    row.fill(color, x, x + width);
  }
  function glyph(x: number, line: number, width: number, offset: number, color: number) {
    for (let i = 0; i < width; i++) {
      const index = offset + line * width + i;
      const byte = art[index >> 1];
      const a = font && width !== 38 ? fontAlpha(font, index) : (index % 2 ? byte & 15 : byte >> 4);
      if (a) row[x + i] = blend(Math.round(a * 32 / 15), color, row[x + i]);
    }
  }
  for (let line = 0; line < height; line++) {
    const y = line - (height-240)/2;
    const gradient = Math.floor(line*239/(height-1));
    if (typeof theme === 'number') {
      const strip = (theme * 240 + gradient) * 4;
      for (let x = 0; x < 4; x++) row[x] = strips[strip+x];
    } else {
      for (let x = 0; x < 4; x++) {
        const bias = (2*bayer[(line%4)*4+x]+1)*239;
        const channel = (shift: number, mask: number) => Math.floor(
          ((((c[0] >> shift)&mask)*(239-gradient) + ((c[1] >> shift)&mask)*gradient)*32 + bias)/(239*32)) << shift;
        row[x] = channel(11,31) | channel(5,63) | channel(0,31);
      }
    }
    for (let x = 4; x < width; x++) row[x] = row[x%4];
    if (header !== 3 && y >= top && y < top + 72) {
      for (let i = 0; i < 4; i++) glyph(center - 116 + 52*i + (i >= 2 ? 24 : 0), y-top, 52, Number(digits[i])*52*72, c[6]);
      const d = Math.abs(Math.abs(y - top - 36) - 14);
      if (header === 2) mark(status[4],center-11,y-top-31,2,11);
      else if (header === 1 && y-top >= 31 && y-top < 41) mark(hours<12?7:8,center-7,y-top-31,2,7);
      else if (font) glyph(center-12, y-top, 24, colonOffset, c[4]);
      else if (d <= 4) {
        const w = Math.floor(Math.sqrt(24 - d*d));
        span(center - w, 2*w + 1, c[4]);
      }
    }
    if (mode === 1 && y >= 170 && y < 184) {
      for (let i = 0; i < 24; i++) {
        if (i === hours || Math.abs(y - 177) < (i % 6 === 0 ? 5 : 3)) span(center - 117 + i*10, 4, i <= hours ? c[4] : c[3]);
      }
    }
    const pos = y-top-lead, card = Math.floor(pos/(h+gap));
    let dy = pos%(h+gap);
    if (mode === 0 && pos >= 0 && card < count && dy < h) {
      const edge = Math.max(0, 14 - Math.min(dy, h-1-dy));
      const inset = 14 - Math.floor(Math.sqrt(196-edge*edge));
      span(14+inset, width-28-2*inset, c[2]);
      dy += (60-h)/2;
      const index = 5+3*card, id = status[index];
      const raw = status[index+1]+256*status[index+2];
      const network = id === 5 || id === 6, mega = network && raw >= 1000;
      const v = Math.min(999,raw-(mega?1000:0));
      const icon = id === 4 && (flags&16) ? 8 : id-1;
      const accent = c[4 + card];
      if (dy >= 11 && dy < 49) glyph(28, dy-11, 38, 37440+3080+icon*1444, accent);
      if (raw === 65535) {
        if (dy >= 28 && dy < 32) { span(width-62,10,accent); span(width-46,10,accent); }
      } else if ((flags&8) && dy >= 20 && dy < 40) {
        const small = (x: number, n: number) => glyph(x, dy-20, 14, 37440+n*280, accent);
        if (v >= 100) small(width-86, Math.floor(v/100));
        if (v >= 10) small(width-72, Math.floor(v/10)%10);
        small(width-58, v%10);
        if (network || id === 8) mark(id===8?11:mega?10:9,width-42,dy-23,3,3);
        else small(width-44,10);
      }
      if (raw !== 65535 && (flags&4) && dy >= 26 && dy < 34) {
        const percent = Math.min(100,network?(mega?v:0):v);
        const p = [3,1,1,0,0,1,1,3][dy-26];
        span(80+p, bar-2*p, c[3]);
        if (raw) span(80+p, Math.max(8, Math.floor(bar*percent/100))-2*p, accent);
      }
    }
    for (let x = 0; x < width; x++) {
      const offset = (line*width+x)*4, rgb = row[x];
      image.data[offset] = (rgb >> 11)*255/31;
      image.data[offset+1] = ((rgb >> 5)&63)*255/63;
      image.data[offset+2] = (rgb&31)*255/31;
      image.data[offset+3] = 255;
    }
  }
  return image;
}
