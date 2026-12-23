// Run from the firmware directory after PlatformIO builds all supported boards.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { parseFirmware, sha256 } from '../../custom-control-deck-manager/src/backend/services/firmwareImage.ts';

const root = fileURLToPath(new URL('../',import.meta.url));
export function* packageFirmware(availableOnly = false) {
  const files = readdirSync(join(root,'profiles')).filter(file => file.endsWith('.ini'));
  assert(files.length);
  for (const profile of files) {
    const config = readFileSync(join(root,'profiles',profile),'utf8');
    const model = Number(config.match(/-D +CCD_MODEL_ID=(\d+)/)?.[1]);
    const env = config.match(/^\[env:([a-zA-Z0-9_-]+)\]$/m)?.[1];
    assert(env && model > 0 && model <= 255,profile);
    const read = name => readFileSync(join(root,'.pio/build',env,name+'.bin'));
    let app;
    try { app = read('firmware'); }
    catch (error) {
      if (!availableOnly || error.code !== 'ENOENT') throw error;
      console.log('No build for',env);
      continue;
    }
    const core = process.env.PLATFORMIO_CORE_DIR || join(homedir(),'.platformio');
    const ota = readFileSync(join(core,'packages/framework-arduinoespressif32/tools/partitions/boot_app0.bin'));
    assert.equal(ota.length,8192);
    const boot = read('bootloader'), partitions = read('partitions');
    assert(boot.length <= 0x7000 && partitions.length === 3072);
    const data = Buffer.alloc(0x10000+app.length,255);
    data.write('CCDPKG01');
    data.writeUInt32LE(boot.length,8);
    boot.copy(data,0x1000);
    partitions.copy(data,0x8000);
    ota.copy(data,0xe000);
    app.copy(data,0x10000);
    data.write(sha256(data.subarray(44)),12,32,'hex');
    const {version} = parseFirmware(data,model);
    yield {env,version,name:'ccd-'+model+'-'+version+'.ccd',data,app,boot,partitions,ota};
  }
}

if (import.meta.main) {
  const output = join(root,'.pio/packages');
  mkdirSync(output,{recursive:true});
  for (const {version,name,data} of packageFirmware()) {
    if (process.argv[2]) assert.equal(process.argv[2],'firmware-v'+version);
    writeFileSync(join(output,name),data);
    console.log(name,sha256(data));
  }
}
