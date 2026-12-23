import { themes } from './dashboardArt.ts';

export type Theme = number | number[];

export function rgb565(hex: string) {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return ((rgb >> 8) & 0xf800) | ((rgb >> 5) & 0x07e0) | ((rgb >> 3) & 31);
}

export function hexColor(n: number) {
  const channels = [Math.round((n >> 11)*255/31), Math.round(((n >> 5)&63)*255/63), Math.round((n&31)*255/31)];
  return '#' + channels.map(c => c.toString(16).padStart(2, '0')).join('');
}

export function parsePalette(value: string | null) {
  if (!value || !/^[0-9]{1,5}(,[0-9]{1,5}){6}$/.test(value)) return undefined;
  const colors = value.split(',').map(Number);
  return colors.every(c => c <= 65535)
    ? colors : undefined;
}

export function buttonColors(theme: Theme) {
  const palette = typeof theme === 'number' ? themes[theme] : theme;
  return {
    button: hexColor(palette[2]), background: hexColor(palette[1]),
    accent: hexColor(palette[4]),
  };
}

export type ButtonColors = ReturnType<typeof buttonColors>;
