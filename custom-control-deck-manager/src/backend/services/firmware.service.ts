import { app, dialog, powerSaveBlocker } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { models } from '../../shared/modelProfiles.ts';
import { t } from '../../shared/language.ts';
import { latestFirmware, parseFirmware, partitionHash, sha256 } from './firmwareImage.ts';

const repository = 'GUuu9/custom-control-deck';
const toolVersion = 'v5.7.0';
const archives: Record<string,string> = {
  'macos-amd64.tar.gz':'a4774eb68d458e8159e3035fd0c4a18542b7fca5bd06482cf258b33f587a77a9',
  'macos-arm64.tar.gz':'91ed98320f1f591ba9c2895bf3b85bdda1a64542447fc314547dbd67cd43623c',
  'linux-amd64.tar.gz':'f35ac7ab299b1fcdcf2a583ef447705dcc2409c48ecf34178bb30587253b042b',
  'linux-aarch64.tar.gz':'fdfca2b662987d76c0c22acee8ef0f07cb57e2e3a54d374cf17409bc14778e07',
  'windows-amd64.zip':'c97911246149141eab535b3a6dd5367cd3c16ba17098bce27ac6af780708c9e9',
};

async function download(url:string, limit:number, digest?:string) {
  const response = await fetch(url,{signal:AbortSignal.timeout(digest ? 120000 : 12000), headers:{'User-Agent':'Custom-Control-Deck'}});
  if (!response.ok || !response.body || !response.url.startsWith('https://')) throw Error('Download failed');
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw Error('File too large');
    chunks.push(Buffer.from(chunk));
  }
  const data = Buffer.concat(chunks);
  if (digest && sha256(data) !== digest) throw Error('Checksum mismatch');
  return data;
}

async function toolArchive() {
  const windows = process.platform === 'win32';
  const system = windows ? 'windows' : process.platform === 'darwin' ? 'macos' : process.platform;
  const arch = process.arch === 'x64' ? 'amd64' : process.arch === 'arm64' && system === 'linux' ? 'aarch64' : process.arch;
  const suffix = system+'-'+arch+(windows ? '.zip' : '.tar.gz');
  const digest = archives[suffix];
  if (!digest) throw Error('Unsupported platform');
  const name = 'esptool-'+toolVersion+'-'+suffix;
  const cache = join(app.getPath('userData'),name);
  let data = await readFile(cache).catch(() => null);
  if (!data || sha256(data) !== digest) {
    data = await download('https://github.com/espressif/esptool/releases/download/'+toolVersion+'/'+name,90000000,digest);
    await writeFile(cache,data,{mode:0o600});
  }
  return {name,data};
}

async function uploader(dir:string) {
  const windows = process.platform === 'win32';
  const {name,data} = await toolArchive();
  // Only extract the pinned archive, never data supplied by a firmware package.
  await writeFile(join(dir,name),data);
  const tar = windows ? join(process.env.SystemRoot ?? 'C:\\Windows','System32','tar.exe') : '/usr/bin/tar';
  await promisify(execFile)(tar,['-xf',name],{cwd:dir,windowsHide:true,timeout:60000});
  const exe = windows ? 'esptool.exe' : 'esptool';
  const paths = await readdir(dir,{recursive:true,withFileTypes:true});
  const found = paths.find(file => file.isFile() && file.name === exe);
  if (!found) throw Error('Missing uploader');
  return join(found.parentPath,exe);
}

function portPath(name:string) {
  if (process.platform === 'win32' && /^COM[1-9]\d*$/i.test(name)) return name;
  const path = name.startsWith('/dev/') ? name : '/dev/'+name;
  if (process.platform !== 'win32' && /^\/dev\/(cu\.|tty[.A-Za-z])[\w.-]+$/.test(path)) return path;
  throw Error('Invalid USB port');
}

type Prepared = { port:Electron.SerialPort; image:ReturnType<typeof parseFirmware>; recovery:boolean; model:number };
export class FirmwareService {
  private prepared?: Prepared;
  private busy = false;
  flashing = false;
  private status = {message:'',progress:0};

  async handle(input:unknown, port:Electron.SerialPort|undefined, release:()=>void) {
    if (!input || typeof input !== 'object') throw Error('Invalid firmware request');
    const {op,model,source,recovery,version} = input as Record<string,unknown>;
    if (op === 'status') return this.status;
    if (this.busy) throw Error('Busy');
    const board = models.find(m => m.id === model);
    if (!board) throw Error('Unsupported model');
    this.busy = true;
    this.status = {message:'',progress:0};
    try {
      if (op === 'flash') {
        const pending = this.prepared;
        this.prepared = undefined;
        if (!pending || pending.port !== port || pending.model !== model) throw Error('Port changed');
        this.flashing = true;
        release();
        return await this.flash(pending);
      }
      this.prepared = undefined;
      if (op !== 'prepare' && op !== 'check') throw Error('Unknown operation');
      if (op === 'check' || source === 'github') {
        this.status = {message:'Checking GitHub Releases…',progress:0};
        const listing = await download('https://api.github.com/repos/'+repository+'/releases?per_page=50',4000000);
        const latest = latestFirmware(JSON.parse(listing.toString()),board.id);
        if (op === 'check') return latest ? {version:latest.version,notes:latest.notes} : null;
        if (!latest || version !== latest.version) throw Error('Release changed');
        this.status = {message:'Downloading firmware…',progress:0};
        const url = 'https://github.com/'+repository+'/releases/download/firmware-v'+latest.version+'/'+latest.name;
        const data = await download(url,0x150000,latest.digest);
        return await this.prepare(port,board,data,recovery,latest.version);
      }
      if (source !== 'local') throw Error('Invalid firmware request');
      const selection = await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'Custom Control Deck',extensions:['ccd','bin']}]});
      if (selection.canceled) return null;
      const file = selection.filePaths[0];
      const info = await stat(file);
      if (!info.isFile() || info.size > 0x150000) throw Error('Invalid file');
      return await this.prepare(port,board,await readFile(file),recovery);
    } finally { this.busy = false; this.flashing = false; }
  }

  private async prepare(port:Electron.SerialPort|undefined, board:typeof models[number], data:Buffer, recovery:unknown, version?:string) {
    if (!port || typeof recovery !== 'boolean') throw Error('No port');
    const image = parseFirmware(data,board.id);
    if ((version && image.version !== version) || (recovery && !image.packed)) throw Error('Invalid package');
    const action = recovery ? t('Install or recover') : t('Update firmware');
    const answer = await dialog.showMessageBox({type:'warning',message:action+' · '+board.name+' · v'+image.version,
      detail:[portPath(port.portName),version ? 'GitHub · '+repository : t('Local file. Only install firmware you trust.'),
        recovery ? t('The board model cannot be verified. Confirm the physical model. Bootloader, partition table, boot selection and app will be written.') :
          t('Only the application partition will be written.'),
        t('Keep USB connected. The first use downloads Espressif esptool (up to 80 MB).'),
        'SHA-256 '+sha256(data)].join('\n'),
      buttons:[t('Cancel'),action],cancelId:0,defaultId:0});
    if (answer.response !== 1) return null;
    this.status = {progress:1,message:'Preparing USB uploader…'};
    try { await toolArchive(); }
    catch { return 'unavailable'; }
    this.prepared = {port,image,recovery,model:board.id};
    return image.version;
  }

  private async flash({port,image,recovery}:Prepared) {
    const lock = powerSaveBlocker.start('prevent-app-suspension');
    let dir:string|undefined;
    try {
      this.status = {progress:1,message:'Preparing USB uploader…'};
      dir = await mkdtemp(join(app.getPath('temp'),'ccd-'));
      const tool = await uploader(dir);
      await delay(800);
      const run = (args:string[]) => new Promise<void>((resolve,reject) => {
        const child = spawn(tool,['--chip','esp32','--port',portPath(port.portName),'--baud','115200',...args],
          {cwd:dir,windowsHide:true,timeout:300000,stdio:['ignore','pipe','ignore']});
        child.stdout.on('data',chunk => {
          if (args[0] !== 'write-flash') return;
          const match = String(chunk).match(/(\d{1,3})(?:\.\d+)?\s*%/);
          if (match) this.status.progress = Math.min(99,10+Math.floor(Number(match[1])*0.89));
        });
        child.once('error',reject);
        child.once('close',code => code === 0 ? resolve() : reject(Error('ESP32 command failed')));
      });
      this.status = {progress:5,message:'Checking the partition table…'};
      await run(['read-flash','0x8000','0xc00','partition.bin']);
      const table = await readFile(join(dir,'partition.bin'));
      if (table.length !== 3072 || (sha256(table) !== partitionHash && !(recovery && table.every(v => v === 255)))) {
        return {ok:false,message:'Unsupported partition table. Nothing was written.'};
      }
      const args = ['write-flash'];
      for (const [offset,data] of recovery ? image.files : image.files.slice(-1)) {
        const file = offset+'.bin';
        await writeFile(join(dir,file),data);
        args.push(offset,file);
      }
      this.status = {progress:10,message:'Writing and verifying firmware…'};
      await run(args);
      this.status = {progress:100,message:'Firmware written. Reconnecting…'};
      return {ok:true,message:'Firmware written. Reconnecting…'};
    } catch {
      return {ok:false,message:this.status.progress === 1 ? 'Could not prepare esptool. Check the network and disk space.' :
        'USB flashing failed. Close serial monitors, check the cable and retry with BOOT if needed.'};
    } finally {
      powerSaveBlocker.stop(lock);
      if (dir) await rm(dir,{recursive:true,force:true}).catch(() => {});
    }
  }
}
