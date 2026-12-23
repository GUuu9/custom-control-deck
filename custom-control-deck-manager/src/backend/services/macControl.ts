import type { Control } from '../../shared/deck.ts';

export function audioScript(control: Extract<Control, 'louder' | 'quieter' | 'mute'>) {
  const property = control === 'mute' ? 'output muted' : 'output volume';
  const change = control === 'mute' ? 'not previousValue' : 'previousValue ' + (control === 'louder' ? '+ 5' : '- 5');
  return `set previousValue to ${property} of (get volume settings)
if previousValue is missing value then return "unsupported"
set nextValue to (${change})
${control === 'mute' ? '' : 'if nextValue > 100 then set nextValue to 100\nif nextValue < 0 then set nextValue to 0'}
set volume ${property} nextValue
set actualValue to ${property} of (get volume settings)
if actualValue is missing value then return "unsupported"
if nextValue is not previousValue and actualValue is previousValue then return "unchanged"
return "ok"`;
}

// NX_SYSDEFINED, subtype 8. Key codes from IOKit ev_keymap.h.
export function mediaScript(control: 'playPause' | 'nextTrack' | 'previousTrack') {
  const key = { playPause: 16, nextTrack: 17, previousTrack: 18 }[control];
  return `ObjC.import('AppKit');
ObjC.import('CoreGraphics');
[0xA00, 0xB00].forEach(function(flags) {
  var event = $.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(
    14, $.NSMakePoint(0, 0), flags, 0, 0, null, 8, (${key} << 16) | flags, -1);
  $.CGEventPost(0, event.CGEvent);
});`;
}
