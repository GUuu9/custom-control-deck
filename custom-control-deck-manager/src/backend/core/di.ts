import { join } from 'node:path';
import { PluginService } from "../services/plugin.service.ts";
import { MonitorService } from "../services/monitor.service.ts";
import { app } from "electron";
import { profileFile } from "./profile.ts";
import { DeckUsecase } from "../usecases/deck.usecase.ts";
import { DeckRepository } from "../repository/deck.repository.ts";
import { TargetService } from "../services/target.service.ts";
import { ipcRoutes } from "../../shared/ipcRoutes.manifest.ts";
import type { CommunicationEntry } from './lifecycle/communication.contract.ts';
import { readIpcConfig as configFactory0 } from "../config/ipc.config.ts";
import { readAutoStart } from '../config/environment.config.ts';
import { createWindowService as factory0 } from "./window.service.ts";
import { createIpcCommunication as factory1 } from "../communications/ipc/createIpc.ts";

function createInitialFeatures() {
  const autoStart0 = true;
  const config0 = autoStart0 ? configFactory0() : undefined;
  const instance0 = factory0({  }) satisfies object;
  const instance1 = factory1({ window: instance0 }) satisfies object;
  const plugins = new PluginService(app.getPath("userData"), app.isPackaged ? join(process.resourcesPath, "examples", "plugins") : undefined);
  const deck = new DeckUsecase(new DeckRepository(profileFile(app.getPath("userData"), "")), new TargetService(), plugins);
  const monitor = new MonitorService();
  for (const route of ipcRoutes) {
    instance1.registerBridge({ route, handle: input => {
      switch (route.method) {
        case 'setLanguage': return instance0.setUiLanguage(input);
        case 'readMetrics': return { ...monitor.read(input), pairing: instance0.pairing, devices: instance0.bluetooth.devices };
        case 'chooseBluetooth': return instance0.bluetooth.choose(input);
        case 'restoreDevice': return instance0.restoreDevice(input);
        case 'rememberBle': return instance0.rememberBle();
        case 'firmware': return instance0.firmwareRequest(input);
        case 'openSerial': return instance0.openSerial();
        case 'exchangeSerial': return instance0.windowsSerial.exchange(input);
        case 'rememberPort': return instance0.rememberPort();
        case 'cancelBluetooth': return instance0.cancelBluetooth();
        case 'enterPin': return instance0.enterPin(input);
        default: return deck.handle(route.method, input);
      }
    } });
  }
  const lifecycleEntries: LifecycleEntry[] = [
    { name: 'plugins', dependencies: ['window'], dispose: () => plugins.dispose() },
    { name: 'window', dependencies: [], dispose: () => instance0.dispose() },
  ];
  const communicationEntries: CommunicationEntry[] = [
    { name: 'ipc', autoStart: autoStart0, start: () => instance1.start(config0 ?? configFactory0()), stop: () => instance1.stop(), dispose: () => instance1.dispose() },
  ];
  return { instances: { window: instance0, ipc: instance1 }, lifecycleEntries, communicationEntries };
}

import { createRuntime } from './runtime.ts';
import type { LifecycleEntry } from './lifecycle/lifecycle.contract.ts';

export function createDi(appEntries: LifecycleEntry[] = []) {
  return createRuntime(createInitialFeatures(), appEntries);
}
