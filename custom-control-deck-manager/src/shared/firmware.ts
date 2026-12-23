export type FirmwareRelease = { version:string; notes:string };
export type FirmwareStatus = { progress:number; message:string };
export function validVersion(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){2}$/.test(value) &&
    value.split('.').every(n => Number(n) <= 255);
}
export function versionNumber(value: string) {
  if (!validVersion(value)) throw Error('Invalid version');
  return value.split('.').reduce((v,n) => v*256+Number(n),0);
}
