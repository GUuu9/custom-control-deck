import type { IpcRoute } from './ipc.contract.ts';
export const ipcRoutes: readonly IpcRoute[] = Object.freeze([
  { path: '/restore-device', method: 'restoreDevice', channel: 'deck:restoreDevice', payload: true },
  { path: '/remember-ble', method: 'rememberBle', channel: 'deck:rememberBle' },
  { path: '/open-serial', method: 'openSerial', channel: 'deck:openSerial' },
  { path: '/exchange-serial', method: 'exchangeSerial', channel: 'deck:exchangeSerial', payload: true },
  { path: '/remember-port', method: 'rememberPort', channel: 'deck:rememberPort' },
  { path: '/bluetooth', method: 'chooseBluetooth', channel: 'deck:chooseBluetooth', payload: true },
  { path: '/cancel', method: 'cancelBluetooth', channel: 'deck:cancel' },
  { path: '/pin', method: 'enterPin', channel: 'deck:pin', payload: true },
  { path: "/metrics" , method: "readMetrics", channel: "deck:metrics", payload: true },
  { path: '/language', method: 'setLanguage', channel: 'deck:language', payload: true },
  { path: '/plugins', method: 'plugins', channel: 'deck:plugins', payload: true },
  { path: '/deck', method: 'listButtons', channel: 'deck:list' },
  { path: '/icon', method: 'buttonIcon', channel: 'deck:icon', payload: true },
  { path: '/pick', method: 'pickTarget', channel: 'deck:pick', payload: true },
  { path: '/save', method: 'saveButtons', channel: 'deck:save', payload: true },
  { path: '/run', method: 'runButton', channel: 'deck:run', payload: true },
]);
