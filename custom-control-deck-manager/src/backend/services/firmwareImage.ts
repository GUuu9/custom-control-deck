import { createHash } from 'node:crypto';
import { validVersion, versionNumber } from '../../shared/firmware.ts';

export const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
export const partitionHash = '148b959cbff1c38aa8e1d5c0ba9d612c54997b945e56a63f41223eef650653a1';
const otaHash = 'f94c5d786a7a8fab06ac5d10e33bf37711a6697636dc037559ea19cc410a17f0';

function esp32(image: Buffer) {
  if (image.length < 64 || image[0] !== 0xe9 || image.readUInt16LE(12) !== 0 || image[23] !== 1 ||
      sha256(image.subarray(0,-32)) !== image.subarray(-32).toString('hex')) throw Error('Invalid ESP32 image');
}

// Recovery packages hold the original flash offsets. Never write the intervening NVS bytes.
export function parseFirmware(data: Buffer, model: number) {
  const packed = data.subarray(0,8).toString('latin1') === 'CCDPKG01';
  const app = packed ? data.subarray(0x10000) : data;
  if (app.length > 0x140000 || app.length < 256 || app.readUInt32LE(32) !== 0xabcd5432) throw Error('Invalid application');
  esp32(app);
  const markers = [...app.toString('latin1').matchAll(/CCD-FW\/1:(\d+):([\d.]+);/g)];
  const version = markers[0]?.[2];
  if (markers.length !== 1 || markers[0][1] !== String(model) || !validVersion(version)) throw Error('Invalid model or version');
  const files: [string,Buffer][] = [];
  if (packed) {
    const size = data.readUInt32LE(8);
    if (size > 0x7000 || sha256(data.subarray(44)) !== data.subarray(12,44).toString('hex')) throw Error('Invalid package');
    const boot = data.subarray(0x1000,0x1000+size), partitions = data.subarray(0x8000,0x8c00), ota = data.subarray(0xe000,0x10000);
    esp32(boot);
    if (sha256(partitions) !== partitionHash || sha256(ota) !== otaHash) throw Error('Unexpected partition layout');
    files.push(['0x1000',boot],['0x8000',partitions],['0xe000',ota]);
  }
  files.push(['0x10000',app]);
  return { version, files, packed };
}

export function latestFirmware(input: unknown, model: number) {
  if (!Array.isArray(input)) throw Error('Invalid release list');
  return input.flatMap(r => {
    if (r?.draft || r?.prerelease || typeof r?.tag_name !== 'string' || !r.tag_name.startsWith('firmware-v')) return [];
    const version = r.tag_name.slice(10);
    if (!validVersion(version) || !Array.isArray(r.assets)) return [];
    const name = 'ccd-' + model + '-' + version + '.ccd';
    const asset = r.assets.find((a: {name?:string}) => a?.name === name);
    if (typeof asset?.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) return [];
    return [{ version, name, digest:asset.digest.slice(7) as string, notes:typeof r.body === 'string' ? r.body.slice(0,1500) : '' }];
  }).sort((a,b) => versionNumber(b.version)-versionNumber(a.version))[0];
}
