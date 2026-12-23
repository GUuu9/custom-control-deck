import { useEffect, useState } from 'react';
import { versionNumber, type FirmwareRelease, type FirmwareStatus } from '../../shared/firmware.ts';
import { t } from '../../shared/language.ts';
import { useDi } from '../core/di/diProvider.tsx';
import { chooseRecoveryPort } from '../utils/radio.ts';

interface Props {
  model: number;
  name: string;
  current?: string;
  usb: boolean;
  offline: boolean;
  busy: boolean;
  setBusy: (value:boolean) => void;
  flash: (version:string) => Promise<string>;
}

export function FirmwarePanel({model,name,current,usb,offline,busy,setBusy,flash}:Props) {
  const { api } = useDi().instances;
  const [release,setRelease] = useState<FirmwareRelease|null>();
  const [status,setStatus] = useState<FirmwareStatus>();
  const [message,setMessage] = useState('');
  const [checking,setChecking] = useState(false);
  const [recovery,setRecovery] = useState(false);
  const canInstall = !checking && !busy && (usb || (offline && recovery));
  const newer = release && (!current || versionNumber(release.version) > versionNumber(current));

  async function check() {
    setChecking(true);
    setMessage('');
    try {
      setRelease(await api.get('/firmware',undefined,{op:'check',model}) as FirmwareRelease|null);
    } catch { setMessage('Could not check GitHub Releases. Try again later.'); }
    finally { setChecking(false); }
  }
  useEffect(() => { void check(); },[model]);
  useEffect(() => { if (!offline) setRecovery(false); },[offline]);

  async function install(source:'local'|'github') {
    if (!canInstall) return;
    setBusy(true);
    setMessage('');
    let polling = true;
    const timer = setInterval(() => {
      void api.get('/firmware',undefined,{op:'status'}).then(value => {
        if (polling) setStatus(value as FirmwareStatus);
      }).catch(() => {});
    },500);
    try {
      if (offline) await chooseRecoveryPort();
      const version = await api.get('/firmware',undefined,{op:'prepare',source,model,recovery:offline,
        version:source === 'github' ? release!.version : null});
      if (!version) return;
      if (version === 'unavailable') {
        setMessage('Could not prepare esptool. Check the network and disk space.');
        return;
      }
      if (typeof version !== 'string') throw Error('Invalid firmware response');
      setMessage(await flash(version));
    } catch {
      setMessage('Could not start the update. Check the USB port, model and firmware file.');
    } finally {
      polling = false;
      clearInterval(timer);
      setStatus(undefined);
      setBusy(false);
    }
  }

  return <section className="panel firmware" aria-label={t('Firmware')}>
    <h2>{t('Firmware')}</h2>
    <h3>{name}</h3>
    <p>{t('Installed version')} · {current ? 'v'+current : t('Unknown')}</p>
    <p>{t('Latest firmware')} · {release ? 'v'+release.version : release === null ? t('No compatible release') : '—'}</p>
    {current && release && !newer && <p>{t('Firmware is up to date.')}</p>}
    {release?.notes && <details><summary>{t('Release notes')}</summary><p>{release.notes}</p></details>}
    {!usb && <p>{t('Connect the selected model via USB to update.')}</p>}
    {offline && <label className="automatic">
      <input type="checkbox" checked={recovery} disabled={busy} onChange={e => setRecovery(e.target.checked)}/>
      {t('First install or recovery · verify the board model manually (.ccd)')}
    </label>}
    <div className="controls">
      <button disabled={busy || checking} onClick={() => void check()}>{t('Check for updates')}</button>
      <button className="primary" disabled={!canInstall || !newer} onClick={() => void install('github')}>{t('Update firmware')}</button>
      <button disabled={!canInstall} onClick={() => void install('local')}>{t('Choose local firmware')}</button>
    </div>
    {busy && <progress max={100} value={status?.progress || undefined}/>}
    <p role="status">{t(checking ? 'Checking GitHub Releases…' : busy ? status?.message || 'Preparing update…' : message)}</p>
  </section>;
}
