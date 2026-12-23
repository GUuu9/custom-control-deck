// The host checks only the process declared in manifest.json.
export function onPress({ running }) {
  return running ? 'shortcut' : 'offline';
}
