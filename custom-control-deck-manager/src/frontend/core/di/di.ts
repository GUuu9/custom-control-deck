import { createIpcApi as factory0 } from "../../apis/ipc.api.ts";

function createInitialFeatures() {
  const instance0 = factory0({  }) satisfies object;
  const lifecycleEntries: LifecycleEntry[] = [
  ];
  return { instances: { api: instance0 }, lifecycleEntries };
}

import { createLifecycle } from './lifecycle.ts';
import type { LifecycleEntry } from './lifecycle.contract.ts';

export function createDi(appEntries: LifecycleEntry[] = []) {
  const features = createInitialFeatures();
  return { ...features, lifecycle: createLifecycle([...features.lifecycleEntries, ...appEntries]) };
}
