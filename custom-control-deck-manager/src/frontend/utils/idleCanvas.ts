import { useEffect, useRef, useState } from 'react';
import type { Plugin } from '../../shared/plugins.ts';
import type { IpcApi } from '../apis/ipc.api.ts';
import { themes } from './dashboardArt.ts';
import { hexColor, type Theme } from './theme.ts';

export type CanvasFrame = { key: string; pixels?: Uint8Array; failed?: boolean };

function palette(theme: Theme) {
  const c = typeof theme === 'number' ? themes[theme] : theme;
  return [c[0], c[2], c[4], c[6]];
}

// Rendering runs independently of the device heartbeat, including during a slow fetch.
export function useIdleCanvas(api: Pick<IpcApi,'get'>, plugins: Plugin[], slot: 'device'|'preview', key: string,
  portrait: boolean, theme: Theme, language: string, font: string) {
  const [frame, setFrame] = useState<CanvasFrame>();
  const gesture = useRef<(points: number[]) => void>(() => {});
  const identity = JSON.stringify([key,portrait,theme,language,font]);
  useEffect(() => {
    const [id,layout] = key.split('.');
    const view = plugins.find(p => p.id === id)?.idle?.find(v => v.layout === layout);
    if (!view) { setFrame(undefined); return; }
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    let queued: number[] | null = null;
    let ready = false;
    const input = { op:'render', id, slot, layout, portrait, language, font, palette:palette(theme).map(hexColor) };
    async function render(points: number[] | null) {
      if (abort.signal.aborted) return;
      if (running) { queued = points; return; }
      running = true;
      clearTimeout(timer);
      const loading = setTimeout(() => setFrame({ key:identity }), 400);
      try {
        const data = await api.get('/plugins', abort.signal, { ...input, gesture:points });
        if (typeof data !== 'string' || data.length !== 6400) throw Error('Invalid canvas');
        const pixels = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        if (pixels.length !== 4800) throw Error('Invalid canvas size');
        ready = true;
        if (!abort.signal.aborted) setFrame(old => old?.key === identity && old.pixels?.every((v,i) => v === pixels[i])
          ? old : { key:identity, pixels });
      } catch {
        ready = false;
        if (!abort.signal.aborted) setFrame({ key:identity, failed:true });
      } finally {
        clearTimeout(loading);
        running = false;
        if (!abort.signal.aborted) {
          const next = queued;
          queued = null;
          timer = setTimeout(() => void render(next), next ? 0 : ready ? (view?.interval ?? 5)*1000 : 10000);
        }
      }
    }
    gesture.current = points => void render(points);
    setFrame({ key:identity });
    void render(null);
    return () => {
      abort.abort();
      clearTimeout(timer);
      gesture.current = () => {};
      void api.get('/plugins',undefined,{op:'releaseScreen',id,slot}).catch(() => {});
    };
  }, [api,plugins,slot,identity,key,portrait,theme,language,font]);
  return { frame:frame?.key === identity ? frame : undefined, gesture };
}

export function drawCanvas(canvas: HTMLCanvasElement, theme: Theme, frame: CanvasFrame | undefined, message: string) {
  const ctx = canvas.getContext('2d')!;
  const colors = palette(theme);
  const { width, height } = canvas;
  if (!frame?.pixels) {
    ctx.fillStyle = hexColor(colors[0]);
    ctx.fillRect(0,0,width,height);
    ctx.fillStyle = hexColor(colors[3]);
    ctx.font = '16px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(message,width/2,height/2);
    return;
  }
  const image = ctx.createImageData(width,height);
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const i = (y>>1)*(width>>1)+(x>>1);
    const rgb = colors[(frame.pixels[i>>2] >> ((i&3)*2)) & 3];
    const offset = (y*width+x)*4;
    image.data[offset] = (rgb>>11)*255/31;
    image.data[offset+1] = ((rgb>>5)&63)*255/63;
    image.data[offset+2] = (rgb&31)*255/31;
    image.data[offset+3] = 255;
  }
  ctx.putImageData(image,0,0);
}
