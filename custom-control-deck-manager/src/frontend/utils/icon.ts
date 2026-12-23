export const iconSize = 64;
type Color = { rgb: number[]; count: number; index: number };

// Split along the widest channel, weighting frequent colors more heavily.
function bucket(colors: Color[]) {
  const range = [0, 1, 2].map(channel => {
    let min = 255, max = 0;
    for (const { rgb } of colors) {
      min = Math.min(min, rgb[channel]);
      max = Math.max(max, rgb[channel]);
    }
    return max - min;
  });
  const width = Math.max(...range);
  const count = colors.reduce((sum, color) => sum + color.count, 0);
  return { colors, count, channel: range.indexOf(width), score: width * Math.sqrt(count) };
}

export function encodeIcon(rgba: Uint8ClampedArray) {
  if (rgba.length !== iconSize * iconSize * 4) throw Error('Invalid icon size');
  const histogram = new Map<number, Color>();
  const pixels: Color[] = [];
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i] & 248, g = rgba[i+1] & 252, b = rgba[i+2] & 248;
    const key = (r << 8) | (g << 3) | (b >> 3);
    let color = histogram.get(key);
    if (!color) {
      color = { rgb: [r, g, b], count: 0, index: 0 };
      histogram.set(key, color);
    }
    color.count++;
    pixels.push(color);
  }
  const palette = [bucket([...histogram.values()])];
  while (palette.length < 64) {
    palette.sort((a, b) => b.score - a.score);
    if (!palette[0].score) break;
    const { colors, channel, count } = palette.shift()!;
    colors.sort((a, b) => a.rgb[channel] - b.rgb[channel]);
    let split = 0, weight = 0;
    while (split < colors.length - 1 && weight < count / 2) weight += colors[split++].count;
    palette.push(bucket(colors.slice(0, split)), bucket(colors.slice(split)));
  }
  const bytes = new Uint8Array(3200);
  const view = new DataView(bytes.buffer);
  palette.forEach(({ colors, count }, index) => {
    const sum = [0, 0, 0];
    for (const color of colors) {
      color.index = index;
      for (let c = 0; c < 3; c++) sum[c] += color.rgb[c] * color.count;
    }
    const r = Math.round(sum[0]/count/8), g = Math.round(sum[1]/count/4), b = Math.round(sum[2]/count/8);
    view.setUint16(index*2, (r << 11) | (g << 5) | b, true);
  });
  // A 128-byte RGB565 palette and four 6-bit indices per three bytes.
  for (let i = 0, p = 128; i < pixels.length; i += 4) {
    const bits = (pixels[i].index << 18) | (pixels[i+1].index << 12) | (pixels[i+2].index << 6) | pixels[i+3].index;
    bytes[p++] = bits >> 16;
    bytes[p++] = bits >> 8;
    bytes[p++] = bits;
  }
  return bytes;
}

// Each packet covers whole 16-byte blocks. Flat regions repeat a packed
// four-pixel group (3 bytes), and repeated blocks can share one literal.
export function* iconPackets(slot: number, data: Uint8Array, staged: boolean) {
  if (data.length !== 3200) throw Error('Invalid icon length');
  for (let pos = 0; pos < data.length;) {
    if (!staged) {
      yield Uint8Array.of(7, slot, pos / 16, ...data.subarray(pos, pos + 16));
      pos += 16;
      continue;
    }
    let size = 3;
    for (let i = 3; i < 16; i++) {
      if (data[pos+i] !== data[pos+i%3]) { size = 16; break; }
    }
    let end = pos + 16;
    while (end < data.length && data[end] === data[pos+(end-pos)%size]) end++;
    const count = Math.floor((end-pos)/16);
    yield Uint8Array.of(7, slot, pos / 16, count, ...data.subarray(pos, pos+size));
    pos += count*16;
  }
}

// Store the normalized image, never a path to the user's original file.
export async function importButtonIcon(file: File) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 10*1024*1024)
    throw Error('Unsupported image');
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = iconSize;
    const ctx = canvas.getContext('2d');
    if (!ctx || !image.width || !image.height) throw Error('Invalid image');
    const scale = iconSize / Math.max(image.width,image.height);
    const w = Math.max(1,Math.round(image.width*scale));
    const h = Math.max(1,Math.round(image.height*scale));
    ctx.imageSmoothingEnabled = scale < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image,Math.floor((iconSize-w)/2),Math.floor((iconSize-h)/2),w,h);
    return canvas.toDataURL('image/png');
  } finally { image.close(); }
}
