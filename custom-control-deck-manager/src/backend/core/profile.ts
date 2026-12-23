import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Keep Chromium storage and device permissions together with the existing button settings.
export function installedProfile(appData: string, current: string) {
  const previous = join(appData, 'CrowDeck Manager');
  return existsSync(previous) && !existsSync(join(current, 'Local Storage'))
    && !existsSync(join(current, 'custom-control-deck.json')) ? previous : current;
}

export function profileFile(directory: string, suffix: '' | '-ble' | '-port') {
  const current = join(directory, 'custom-control-deck' + suffix + '.json');
  const previous = join(directory, 'crowdeck' + suffix + '.json');
  return !existsSync(current) && existsSync(previous) ? previous : current;
}
