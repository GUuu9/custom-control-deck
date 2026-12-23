export const colonOffset = 52*72*10 + 14*20*11;
export const fontBytes = (colonOffset + 24*72)/4;
export type ClockFont = { name: string; data: Uint8Array };
export type LocalFont = { fullName: string; postscriptName: string; blob(): Promise<Blob> };

export function loadClockFont(): ClockFont | null {
  try {
    const saved = JSON.parse(localStorage.getItem('clockFont') ?? 'null');
    if (typeof saved?.name !== 'string' || typeof saved.data !== 'string') return null;
    const data = Uint8Array.from(atob(saved.data), c => c.charCodeAt(0));
    return data.length === fontBytes ? { name: saved.name, data } : null;
  } catch { return null; }
}

export function fontAlpha(data: Uint8Array, index: number) {
  return ((data[index >> 2] >> ((index & 3)*2)) & 3)*5;
}

export async function renderClockFont(name: string, source: Blob): Promise<ClockFont> {
  const family = 'CustomControlDeck' + crypto.randomUUID().replaceAll('-', '');
  const face = await new FontFace(family, await source.arrayBuffer()).load();
  document.fonts.add(face);
  try {
    const data = new Uint8Array(fontBytes);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let index = 0;
    function draw(chars: string, width: number, height: number) {
      canvas.width = width;
      canvas.height = height;
      ctx.font = '100px ' + family;
      const metrics = [...chars].map(c => ctx.measureText(c));
      const widest = Math.max(...metrics.map(m => m.actualBoundingBoxLeft + m.actualBoundingBoxRight));
      const above = Math.max(...metrics.map(m => m.actualBoundingBoxAscent));
      const below = Math.max(...metrics.map(m => m.actualBoundingBoxDescent));
      const scale = Math.min((width-2)/widest, (height-2)/(above+below));
      if (!Number.isFinite(scale) || scale <= 0) throw Error('Invalid glyph bounds');
      ctx.font = (100*scale) + 'px ' + family;
      for (const c of chars) {
        ctx.clearRect(0, 0, width, height);
        const m = ctx.measureText(c);
        ctx.fillText(c, (width+m.actualBoundingBoxLeft-m.actualBoundingBoxRight)/2,
          (height+(above-below)*scale)/2);
        const pixels = ctx.getImageData(0, 0, width, height).data;
        let visible = false;
        for (let i = 3; i < pixels.length; i += 4, index++) {
          const alpha = Math.round(pixels[i]/85);
          if (alpha) visible = true;
          data[index >> 2] |= alpha << ((index & 3)*2);
        }
        if (!visible) throw Error('Empty glyph');
      }
    }
    draw('0123456789', 52, 72);
    draw('0123456789%', 14, 20);
    draw(':', 24, 72);
    return { name, data };
  } finally { document.fonts.delete(face); }
}
