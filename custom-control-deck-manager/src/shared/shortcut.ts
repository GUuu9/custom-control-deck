// Physical US keyboard positions, mapped to macOS key codes and Windows virtual keys.
export const modifiers = ['Ctrl', 'Alt', 'Shift', 'Meta'];
export const codes = new Map<string, [number, number]>([
  ['Ctrl',[59,17]], ['Alt',[58,18]], ['Shift',[56,16]], ['Meta',[55,91]],
  ['Enter',[36,13]], ['Space',[49,32]], ['Tab',[48,9]], ['Escape',[53,27]],
  ['Backspace',[51,8]], ['Delete',[117,46]], ['Home',[115,36]], ['End',[119,35]],
  ['PageUp',[116,33]], ['PageDown',[121,34]], ['Left',[123,37]], ['Up',[126,38]],
  ['Right',[124,39]], ['Down',[125,40]], ['Minus',[27,189]], ['Equal',[24,187]],
  ['Comma',[43,188]], ['Period',[47,190]], ['Slash',[44,191]], ['Backquote',[50,192]],
  ['BracketLeft',[33,219]], ['BracketRight',[30,221]], ['Backslash',[42,220]],
  ['Semicolon',[41,186]], ['Quote',[39,222]],
]);
[0,11,8,2,14,3,5,4,34,38,40,37,46,45,31,35,12,15,1,17,32,9,13,7,16,6].forEach(
  (mac,i) => codes.set(String.fromCharCode(65+i), [mac,65+i]));
[29,18,19,20,21,23,22,26,28,25].forEach((mac,i) => codes.set(String(i), [mac,48+i]));
[122,120,99,118,96,97,98,100,101,109,103,111].forEach((mac,i) => codes.set('F'+(i+1), [mac,112+i]));
export const keys = [...codes.keys()].filter(key => !modifiers.includes(key));

export function checkShortcut(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length > 40) throw Error('Invalid shortcut');
  const parts = value.split('+');
  if (!keys.includes(parts.pop() ?? '') || parts.some(p => !modifiers.includes(p)) ||
      new Set(parts).size !== parts.length) throw Error('Invalid shortcut');
}

export function shortcutLabel(value: string) {
  return value.replace('Meta+', '⌘/Win+').replaceAll('+', ' + ');
}
