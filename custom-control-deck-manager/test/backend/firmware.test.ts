import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFirmware, latestFirmware, sha256 } from '../../src/backend/services/firmwareImage.ts';

test('firmware images must match the board, app header and appended digest', () => {
  const body = Buffer.alloc(512);
  body[0] = 0xe9;
  body[23] = 1;
  body.writeUInt32LE(0xabcd5432,32);
  body.write('CCD-FW/1:2:0.1.0;',80);
  const image = Buffer.concat([body,Buffer.from(sha256(body),'hex')]);
  assert.equal(parseFirmware(image,2).version,'0.1.0');
  assert.throws(() => parseFirmware(image,1));
  image[120] ^= 1;
  assert.throws(() => parseFirmware(image,2));
  assert.throws(() => parseFirmware(image.subarray(0,30),2));
});

test('select newest compatible stable firmware by numeric version and require a digest', () => {
  const release = (v:string,id=1) => ({tag_name:'firmware-v'+v,assets:[
    {name:'ccd-'+id+'-'+v+'.ccd',digest:'sha256:'+'a'.repeat(64)}]});
  const entries = [release('1.9.0'),release('1.10.0'),release('2.0.0',2),
    {...release('3.0.0'),prerelease:true},{...release('4.0.0'),draft:true}];
  assert.equal(latestFirmware(entries,1)?.version,'1.10.0');
  assert.equal(latestFirmware(entries,3),undefined);
  const bad = release('5.0.0');
  bad.assets[0].digest = '';
  assert.equal(latestFirmware([bad],1),undefined);
});
