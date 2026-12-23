// Collect existing distributables only. Leave Electron and PlatformIO staging intact.
import assert from 'node:assert/strict';
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageFirmware } from '../custom-control-deck-firmware/scripts/packageFirmware.mjs';
import { sha256 } from '../custom-control-deck-manager/src/backend/services/firmwareImage.ts';

const root = fileURLToPath(new URL('../',import.meta.url));
const target = process.argv[2] ?? 'all';
assert(['all','manager','firmware'].includes(target),'Expected manager or firmware');
let count = 0;
function archive(group,files) {
  const dir = join(root,'releases',group);
  const sums = new Map();
  const manifest = join(dir,'SHA256SUMS.txt');
  const previous = existsSync(manifest) ? readFileSync(manifest,'utf8') : '';
  for (const line of previous.split('\n').filter(Boolean)) {
    const match = line.match(/^([a-f0-9]{64})  ([A-Za-z0-9_. -]+)$/);
    assert(match && !['.','..','SHA256SUMS.txt'].includes(match[2]),'Invalid checksum entry');
    const [,hash,name] = match;
    assert.equal(sha256(readFileSync(join(dir,name))),hash,'Changed archive: '+name);
    sums.set(name,hash);
  }
  for (const [name,source] of Object.entries(files)) {
    const path = join(dir,name);
    const hash = sha256(Buffer.isBuffer(source) ? source : readFileSync(source));
    if (existsSync(path)) assert.equal(sums.get(name) ?? sha256(readFileSync(path)),hash,'Release conflict: '+path);
    sums.set(name,hash);
  }
  mkdirSync(dir,{recursive:true});
  for (const [name,source] of Object.entries(files)) {
    const path = join(dir,name);
    if (existsSync(path)) continue;
    if (Buffer.isBuffer(source)) writeFileSync(path,source,{flag:'wx'});
    else copyFileSync(source,path,constants.COPYFILE_EXCL);
    assert.equal(sha256(readFileSync(path)),sums.get(name),'Copy mismatch: '+name);
  }
  const output = [...sums.keys()].sort().map(name => sums.get(name)+'  '+name+'\n').join('');
  if (output !== previous) writeFileSync(manifest,output);
  console.log(dir);
  count++;
}

if (target !== 'firmware') {
  const dir = join(root,'custom-control-deck-manager/release');
  const groups = new Map();
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    const match = name.match(/^Custom[ -]Control[ -]Deck[ -]Manager(?: Setup |-)(\d+\.\d+\.\d+)(?:-linux-(?:arm64|x86_64))?\.(?:exe|dmg|AppImage)$/);
    if (!match) continue;
    const version = match[1];
    if (!groups.has(version)) groups.set(version,{});
    groups.get(version)[name] = join(dir,name);
  }
  for (const [version,files] of groups) archive('manager/v'+version,files);
}
if (target !== 'manager') {
  for (const {env,version,name,data,app,boot,partitions,ota} of packageFirmware(true)) {
    archive('firmware/v'+version+'/'+env,{
      [name]:data,'firmware.bin':app,'bootloader.bin':boot,'partitions.bin':partitions,'boot_app0.bin':ota,
      'LICENSE':join(root,'LICENSE'),'MATERIAL-LICENSE.txt':join(root,'custom-control-deck-firmware/MATERIAL-LICENSE.txt'),
    });
  }
}
assert(count,'No matching builds found');
