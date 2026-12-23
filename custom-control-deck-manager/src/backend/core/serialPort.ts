import type { SerialPort } from 'electron';

export function portKey(port: SerialPort) {
  const identity = port.serialNumber || port.deviceInstanceId || port.portName;
  return identity ? JSON.stringify([port.vendorId, port.productId, identity]) : '';
}

export function savedPortId(ports: readonly SerialPort[], key: string) {
  const matches = ports.filter(port => key && portKey(port) === key);
  return matches.length === 1 ? matches[0].portId : '';
}

export function permitsPort(port: SerialPort, selected: SerialPort | undefined, saved: string) {
  const key = portKey(port);
  if (!key) return false;
  return selected ? selected.portName === port.portName && portKey(selected) === key : saved === key;
}
