import { t } from '../../shared/language.ts';

import { models } from '../../shared/modelProfiles.ts';
export { models };

export function selectedModel(id: string | null) {
  return models.find(model => String(model.id) === id);
}

export function modelError(expected: typeof models[number], actual: number) {
  if (actual === 0 || actual === expected.id) return '';
  const found = models.find(m => m.id === actual);
  return found ? t('You selected {0}. The connected device is {1}.', expected.name, found.name)
    : t('Unknown model ({0}). Update Manager.', actual);
}
