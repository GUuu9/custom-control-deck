import type { ButtonGrid } from '../../shared/deck.ts';
import { models, selectedModel, modelError } from '../utils/models.ts';
import type { Plugin } from '../../shared/plugins.ts';
import { pluginText, t, languages, type Language } from '../../shared/language.ts';
import appIcon from '../resource/appIcon.png';
import { drawCanvas, useIdleCanvas } from '../utils/idleCanvas.ts';
import { keys, loadStatus, names, readingsPacket, statusPacket, type Readings } from '../../shared/status.ts';
import { FirmwarePanel } from './firmwarePanel.tsx';
import { StatusEditor } from './statusEditor.tsx';
import { loadClockFont, renderClockFont, type LocalFont } from '../utils/clockFont.ts';
import { openWindowsPort } from '../utils/windowsPort.ts';
import { themes } from '../utils/dashboardArt.ts';
import { buttonColors, type ButtonColors, hexColor, parsePalette, rgb565, type Theme } from '../utils/theme.ts';
import { controlIcon } from '../utils/controlIcon.ts';
import { dashboard } from '../utils/dashboard.ts';
import { useEffect, useRef, useState } from 'react';
import { useDi } from '../core/di/diProvider.tsx';
import { defaultDeviceName, executionMessage, type ButtonInfo } from '../../shared/deck.ts';
import { Radio, SerialConnectionError, SerialLink, SyncError, validBroadcastName, type DeckLink } from '../utils/radio.ts';

type TransportKind = 'ble' | 'serial';

const colorLabels = { button: 'Button', background: 'Background', accent: 'Action icons' };
const colorKeys = Object.keys(colorLabels) as (keyof ButtonColors)[];

function savedColors(theme: Theme) {
  const colors = buttonColors(theme);
  for (const key of colorKeys) {
    const value = localStorage.getItem('deckColor.' + key);
    if (value && /^#[0-9a-f]{6}$/i.test(value)) colors[key] = value;
  }
  return colors;
}

export function loadColors(theme: Theme) {
  const mode = localStorage.getItem('buttonStyle');
  const legacy = !mode && localStorage.getItem('deckColor.button') !== null;
  return mode === 'custom' || legacy ? savedColors(theme) : null;
}

const modes = ['PC status', 'Clock', 'Photo'];
const themeNames = ['Ocean Mint', 'Purple Aurora', 'Sunset Amber', 'Custom'];
const swatches = ['Top', 'Bottom', 'Card', 'Shade', 'Accent', 'Item 2', 'Clock / 3'];
const sensitivityLabels = ['Very low', 'Low', 'Normal', 'High', 'Very high'];
const brightnessLevels = Array.from({ length: 19 }, (_, i) => 10 + i*5);
const delays = [5, 15, 30, 60, 120];
type Metrics = Readings & { cpu: number; ram: number; pairing: boolean; devices: { id: string; name: string }[] };

function stored(key: string, allowed: number[], fallback: number) {
  const value = Number(localStorage.getItem(key));
  return allowed.includes(value) ? value : fallback;
}

const orientations = ['Landscape', 'Portrait', 'Landscape (flipped)', 'Portrait (flipped)'];
const gestures = ['Horizontal', 'Vertical'];

export function loadLayout() {
  const value = Number(localStorage.getItem('deckLayout'));
  return Number.isInteger(value) && value >= 0 && value < 16 ? value & 7 : 0;
}

function Photo({ portrait }: { portrait: boolean }) {
  const width = portrait ? 240 : 320, height = portrait ? 320 : 240;
  const filename = portrait ? 'custom-control-deck-p.rgb' : 'custom-control-deck.rgb';
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  async function crop(file: File) {
    setReady(false);
    setError(false);
    try {
      const image = await createImageBitmap(file);
      const ctx = canvas.current!.getContext('2d')!;
      const scale = Math.max(width / image.width, height / image.height);
      const w = image.width * scale, h = image.height * scale;
      ctx.fillStyle = 'black';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, (width-w)/2, (height-h)/2, w, h);
      image.close();
      setReady(true);
    } catch { setError(true); }
  }
  function download() {
    const pixels = canvas.current!.getContext('2d')!.getImageData(0, 0, width, height).data;
    const buffer = new ArrayBuffer(width*height*2);
    const data = new DataView(buffer);
    for (let i = 0; i < pixels.length; i+=4) {
      data.setUint16(i/2, ((pixels[i]&248)<<8) | ((pixels[i+1]&252)<<3) | (pixels[i+2]>>3), true);
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([buffer]));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return <div className="photo">
    <label>{t("Choose photo")}<input type="file" accept="image/png,image/jpeg" onChange={e => {
      const file = e.target.files?.[0];
      if (file) void crop(file);
    }}/></label>
    <canvas ref={canvas} hidden={!ready} width={width} height={height} aria-label={t("Cropped photo preview")}/>
    {error && <p>{t("Could not read the photo.")}</p>}
    <button disabled={!ready} onClick={download}>{t("Save photo for microSD")}</button>
    <p>{t('Copy {0} to the root of the card. Turn off the board before inserting it.', filename)}</p>
  </div>;
}

export function loadTheme() {
  const index = stored('idleTheme', [0, 1, 2, 3], 0);
  return index === 3 ? parsePalette(localStorage.getItem('customPalette')) ?? 0 : index;
}

export type ManagerTab = 'edit' | 'screen' | 'plugins' | 'firmware' | 'ble' | 'settings';

interface PanelProps {
  plugins: Plugin[];
  language: Language;
  changeLanguage: (value: string) => void;
  languageError: boolean;
  layout: number;
  setLayout: (layout: number) => void;
  tab: ManagerTab;
  setTab: (tab: ManagerTab) => void;
  ready: boolean;
  enabled: boolean;
  buttons: ButtonInfo[];
  pageCount: number;
  grid: ButtonGrid;
  setDeviceSlots: (slots: number | undefined) => void;
  model: ReturnType<typeof selectedModel>;
  setModel: (model: typeof models[number]) => void;
  previewMetrics: string;
  onReadings: (values: Readings) => void;
  onExecution: (message: string) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  colors: ButtonColors;
  custom: ButtonColors | null;
  setCustom: (colors: ButtonColors | null) => void;
}

export function Panel({ plugins, language, changeLanguage, languageError, layout, setLayout, tab, setTab, ready, enabled, buttons, pageCount, grid, model, setModel, setDeviceSlots, previewMetrics, onReadings, onExecution,
  theme, setTheme, colors, custom, setCustom }: PanelProps) {
  const { api } = useDi().instances;
  const radio = useRef<DeckLink | null>(null);
  const [updating, setUpdating] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [transport, setTransport] = useState<TransportKind>(() =>
    localStorage.getItem('connectionType') === 'serial' ? 'serial' : 'ble');
  const [state, setState] = useState<'off' | 'busy' | 'on'>('off');
  const [auto, setAuto] = useState(() => localStorage.getItem('autoConnect') !== 'off');
  const automatic = useRef(false);
  const [manualStop, setManualStop] = useState(false);
  const remembered = useRef<DeckLink | null>(null);
  const rediscoverBle = useRef(false);
  const confirmed = useRef<DeckLink | null>(null);
  const manualLink = useRef<DeckLink | null>(null);
  const [savedName, setSavedName] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [nameBusy, setNameBusy] = useState(false);
  const [nameStatus, setNameStatus] = useState('');
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState(custom);
  const [previewTheme, setPreviewTheme] = useState<Theme>(theme);
  const sampleColors = draft ?? buttonColors(previewTheme);
  const sample = controlIcon(buttons.find(b => b.control)?.control ?? 'playPause', sampleColors);
  const preview = useRef<HTMLCanvasElement>(null);
  const views = plugins.flatMap(p => (p.idle ?? []).map(v => ({
    key: p.id + '.' + v.layout, interactive: !!v.interactive, label: pluginText(p,v.label),
  })));
  const [selectedMode, setMode] = useState(() => localStorage.getItem('idleMode') ?? '0');
  // Preserve the saved key while the plugin catalog loads.
  const resolve = (key: string) => views.find(v => v.key === key)?.key ??
    (key === '1' || key === '2' ? Number(key) : 0);
  const mode = resolve(selectedMode);
  const [sensitivity, setSensitivity] = useState(() => stored('deckSensitivity', [1,2,3,4,5], 3));
  const [previewSensitivity, setPreviewSensitivity] = useState(sensitivity);
  const [brightness, setBrightness] = useState(() => stored('deckBrightness', brightnessLevels, 100));
  const [previewBrightness, setPreviewBrightness] = useState(brightness);
  const [seconds, setSeconds] = useState(() => stored('idleSeconds', delays, 15));
  const [status, setStatus] = useState(() => loadStatus(localStorage.getItem('pcStatus')));
  const [previewStatus, setPreviewStatus] = useState(status);
  const [editingStatus, setEditingStatus] = useState(false);
  const [previewKey, setPreviewMode] = useState(selectedMode);
  const previewMode = resolve(previewKey);
  const [previewSeconds, setPreviewSeconds] = useState(seconds);
  const [font, setFont] = useState(loadClockFont);
  const [previewFont, setPreviewFont] = useState(font);
  const [fonts, setFonts] = useState<LocalFont[]>([]);
  const [fontBusy, setFontBusy] = useState(false);
  const [fontError, setFontError] = useState('');
  const [fontStatus, setFontStatus] = useState('');
  const fontFile = useRef<HTMLInputElement>(null);
  const [previewLayout, setPreviewLayout] = useState(layout);
  const portrait = !!(previewLayout & 1);
  const [canvasStatus,setCanvasStatus] = useState('');
  const interactive = views.find(v => v.key === mode)?.interactive ?? false;
  const sameView = previewMode === mode && portrait === !!(layout&1) && previewTheme === theme && previewFont === font;
  const activeCanvas = useIdleCanvas(api, plugins, 'device',
    typeof mode === 'string' && (state === 'on' || (tab === 'screen' && sameView)) ? mode : '',
    !!(layout&1), theme, language, font?.name ?? '');
  const previewCanvas = useIdleCanvas(api, plugins, 'preview',
    typeof previewMode === 'string' && !sameView && tab === 'screen' ? previewMode : '',
    portrait, previewTheme, language, previewFont?.name ?? '');
  const previewFrame = sameView ? activeCanvas.frame : previewCanvas.frame;
  const activeFrame = activeCanvas.frame;
  const gesture = activeCanvas.gesture;
  const changed = sensitivity !== previewSensitivity || brightness !== previewBrightness || status !== previewStatus || font !== previewFont || previewLayout !== layout || previewTheme !== theme || draft !== custom || previewKey !== selectedMode || previewSeconds !== seconds;

  async function listFonts() {
    setFontBusy(true);
    setFontError('');
    try {
      const local: Window & { queryLocalFonts?(): Promise<LocalFont[]> } = window;
      const list = await local.queryLocalFonts?.();
      if (!list?.length) throw Error('Empty font list');
      setFonts(list.sort((a,b) => a.fullName.localeCompare(b.fullName)));
    } catch {
      setFontError('Could not list installed fonts. Choose a TTF or OTF file.');
    } finally { setFontBusy(false); }
  }

  async function chooseFont(source: File | LocalFont) {
    setFontBusy(true);
    setFontError('');
    try {
      const selected = source instanceof File
        ? await renderClockFont(source.name, source)
        : await renderClockFont(source.fullName, await source.blob());
      setPreviewFont(selected);
    } catch {
      setFontError('Could not read this font. Choose a different one.');
    } finally { setFontBusy(false); }
  }

  function applyScreen() {
    if (previewFont !== font) {
      if (previewFont) localStorage.setItem('clockFont', JSON.stringify({
        name: previewFont.name, data: btoa(String.fromCharCode(...previewFont.data)),
      }));
      else localStorage.removeItem('clockFont');
      setFont(previewFont);
      setFontStatus('');
    }
    if (Array.isArray(previewTheme)) localStorage.setItem('customPalette', previewTheme.join(','));
    if (draft) for (const key of colorKeys) localStorage.setItem('deckColor.' + key, draft[key]);
    localStorage.setItem('buttonStyle', draft ? 'custom' : 'theme');
    localStorage.setItem('deckLayout', String(previewLayout));
    setLayout(previewLayout);
    setCustom(draft);
    setTheme(previewTheme);
    localStorage.setItem('pcStatus', JSON.stringify(previewStatus));
    setStatus(previewStatus);
    setMode(previewKey);
    localStorage.setItem('deckSensitivity', String(previewSensitivity));
    setSensitivity(previewSensitivity);
    localStorage.setItem('deckBrightness', String(previewBrightness));
    setBrightness(previewBrightness);
    setSeconds(previewSeconds);
  }

  const [metrics, setMetrics] = useState<Metrics>();
  const [paused, setPaused] = useState(false);
  const [synced, setSynced] = useState<ButtonInfo[] | null>(null);
  const active = useRef(false);
  const assigned = useRef(buttons);
  assigned.current = buttons;
  active.current = enabled && !updating && !paused && state === 'on' && synced === buttons;
  const verify = useRef<((ok: boolean) => void) | null>(null);
  const [code, setCode] = useState('');
  const [typed, setTyped] = useState('');

  async function updateName(link: DeckLink, name?: string) {
    setNameBusy(true);
    setNameStatus('');
    try {
      const stored = await link.broadcastName(name);
      if (radio.current !== link) return;
      setSavedName(stored);
      setNameDraft(stored);
      if (name !== undefined) setNameStatus('Saved to device. Disconnect and scan again.');
    } catch {
      if (radio.current === link) setNameStatus(name === undefined
        ? 'Could not read the name. Check that your firmware supports renaming.'
        : 'Could not confirm the name change. Try again.');
    } finally {
      if (radio.current === link) setNameBusy(false);
    }
  }

  function stop(message: string, keepPort = false) {
    setFontStatus('');
    setSavedName('');
    setNameDraft('');
    setNameStatus('');
    setNameBusy(false);
    setSearching(false);
    setLegacy(false);
    setDeviceSlots(undefined);
    active.current = false;
    setSynced(null);
    confirmed.current = null;
    const old = radio.current;
    radio.current = null;
    verify.current?.(false);
    verify.current = null;
    old?.close();
    if (!keepPort) void api.get('/cancel').catch(() => {});
    setCode('');
    setState('off');
    setNotice(message);
  }

  async function flash(version: string) {
    if (!model || transport !== 'serial' || (state === 'on' && (!radio.current || legacy))) throw Error('USB unavailable');
    setManualStop(true);
    stop('Preparing update…',true);
    const result = await api.get('/firmware',undefined,{op:'flash',model:model.id}) as {ok:boolean;message:string};
    if (!result.ok) { setNotice(result.message); return result.message; }
    setNotice(result.message);
    await new Promise(resolve => setTimeout(resolve,1800));
    const eventName = 'custom-control-deck-restore-serial';
    let attempt: Promise<void> | undefined;
    function reconnect(event: Event) {
      event.preventDefault();
      attempt = connect(serialLink());
    }
    window.addEventListener(eventName,reconnect,{once:true});
    try {
      await api.get('/restore-device',undefined,'serial');
      await attempt;
    } catch { /* The flash finished. Only the follow-up check failed. */ }
    finally { window.removeEventListener(eventName,reconnect); }
    if (radio.current?.firmwareVersion === version) {
      if (await api.get('/remember-port').catch(() => false)) {
        localStorage.setItem('known.serial','yes');
        localStorage.setItem('known.model.serial',String(model.id));
      }
      return 'Update complete. Installed version verified.';
    }
    return 'Firmware written. Reconnect via USB to verify the version.';
  }

  function serialLink() {
    return new SerialLink(undefined, () => openWindowsPort(api));
  }

  async function connect(retry?: DeckLink) {
    if (!model || radio.current) return;
    automatic.current = !!retry;
    const kind = transport;
    setManualStop(false);
    const link = radio.current = retry ?? (kind === 'serial' ? serialLink() : new Radio());
    manualLink.current = retry ? null : link;
    setCode('');
    setTyped('');
    setMetrics(undefined);
    setSearching(kind === 'ble' && !retry);
    setState('busy');
    setNotice(retry ? 'Reconnecting to your previous device.' : kind === 'serial'
      ? 'Choose a USB serial port.'
      : 'Scanning for Custom Control Deck devices for up to 30 seconds.');
    try {
      await link.connect(value => new Promise<boolean>(resolve => {
        if (radio.current !== link) { resolve(false); return; }
        verify.current = resolve;
        setTyped('');
        setCode(value);
        setNotice('Enter the six digits shown under “Verify in Custom Control Deck” on the device.');
      }), (id, request) => {
        if (radio.current !== link || !active.current || !assigned.current.some(b => b.id === id && !b.display)) return;
        const report = (message: string) => {
          if (radio.current !== link) return;
          const result = t("Button {0} · {1}", id, message);
          setNotice(result);
          onExecution(result);
        };
        const input = request ? { id, kind: request.kind, level: request.level } : { id };
        void api.get('/run', undefined, input).then(async result => {
          if (radio.current !== link) return;
          if (request) await link.replyLevel(Uint8Array.of(17, id, request.sequence, typeof result === 'number' ? result : 255));
          report(executionMessage(result));
        }, async () => {
          if (request && radio.current === link) await link.replyLevel(Uint8Array.of(17, id, request.sequence, 255));
          report(t("Action failed. Check the target and permissions."));
        }).catch(() => report(t("Could not send the new level to the device.")));
      }, () => {
        if (radio.current !== link) return;
        stop('Connection lost.');
      });
      if (radio.current !== link) return;
      setNotice('Checking device model…');
      const now = new Date();
      const actual = await link.identify(Uint8Array.of(1, 0, 0, now.getHours(), now.getMinutes(), 0, 15));
      if (radio.current !== link) return;
      const mismatch = modelError(model, actual);
      if (mismatch) throw new SyncError(mismatch);
      const required = Math.max(model.landscape.cols * model.landscape.rows, model.portrait.cols * model.portrait.rows);
      if (link.capacity !== undefined && link.capacity < required) throw new SyncError(t('Layout not confirmed. Check the connection and firmware version.'));
      setDeviceSlots(link.capacity ?? 0);
      setLegacy(actual === 0);
      setState('on');
      setNotice('');
    } catch (error) {
      if (radio.current !== link) return;
      if (error instanceof SyncError) {
        setManualStop(true);
        stop(error.message);
        return;
      }
      const retrying = !!retry && !verify.current;
      if (!retrying) setManualStop(true);
      if (kind === 'serial') {
        const message = error instanceof SerialConnectionError ? error.message : 'Could not initialize USB.';
        stop(retrying ? t(message) + t(" Scanning again.") : message);
      } else if (retrying) {
        rediscoverBle.current = true;
        stop('Could not reach the saved BLE device. Scanning again.');
      } else {
        stop('Connection failed. Check Bluetooth permissions, pairing and the verification code.');
      }
    }
  }

  useEffect(() => () => {
    verify.current?.(false);
    radio.current?.close();
    radio.current = null;
  }, []);

  useEffect(() => {
    localStorage.setItem('connectionType', transport);
  }, [transport]);

  useEffect(() => {
    if (updating || !ready || !auto || manualStop || state !== 'off' || !model ||
        localStorage.getItem('known.model.' + transport) !== String(model.id)) return;
    const id = localStorage.getItem('known.' + transport) ?? '';
    if (!id) return;
    let disposed = false;
    const eventName = 'custom-control-deck-restore-' + transport;
    function startChooser(event: Event) {
      if (disposed || radio.current) return;
      event.preventDefault();
      void connect(transport === 'serial' ? serialLink() : new Radio());
    }
    async function restore() {
      if (disposed || radio.current) return;
      if (transport === 'ble' && !rediscoverBle.current) {
        const link = remembered.current?.retry() ?? await Radio.remembered(id).catch(() => null);
        if (disposed || radio.current) return;
        if (link) {
          void connect(link);
          return;
        }
      }
      window.addEventListener(eventName, startChooser, { once: true });
      try {
        const started = await api.get('/restore-device', undefined, transport);
        if (!started && !disposed && !radio.current) {
          setNotice(transport === 'ble'
            ? 'Connect manually via BLE once to save the device ID.'
            : 'Connect manually via USB once to save the port.');
        }
      } catch {
        if (!disposed && !radio.current) setNotice(t("Could not start scanning. Connect manually."));
      } finally {
        window.removeEventListener(eventName, startChooser);
      }
    }
    const timer = setTimeout(restore, 1500);
    return () => {
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener(eventName, startChooser);
    };
  }, [updating, ready, auto, manualStop, state, transport, model]);

  useEffect(() => {
    if (previewMode === 2 || !preview.current) return;
    const now = new Date();
    const canvas = preview.current;
    if (typeof previewMode === 'string') {
      const message = previewFrame?.failed ? t('Unable to load. Retrying…') : t('Loading…');
      canvas.setAttribute('aria-label', previewFrame?.pixels ? views.find(v => v.key === previewMode)!.label : message);
      drawCanvas(canvas,previewTheme,previewFrame,message);
      return;
    }
    const label = previewMode === 1 ? now.toTimeString().slice(0,5) :
      [previewStatus.header === 3 ? '' : previewStatus.header === 2 ? now.toLocaleDateString(language) :
        now.toLocaleTimeString(language, { hour12: previewStatus.header === 1 }),
        ...previewStatus.items.map(key => t(names[key]) + ' ' + (metrics?.[key] ?? '--'))].join(' ');
    canvas.setAttribute('aria-label', label);
    canvas.getContext('2d')?.putImageData(dashboard(previewMode, previewTheme, now,
      statusPacket(previewStatus, now, metrics), portrait, previewFont?.data), 0, 0);
  }, [previewFrame, previewStatus, previewMode, previewTheme, metrics, portrait, previewFont, language]);

  useEffect(() => {
    const tiles = keys.filter(key => buttons.some(b => b.display === key) ||
      (tab === 'edit' && previewMetrics.split(',').includes(key)));
    const requested = [...new Set([...tiles, ...(mode === 0 ? status.items : []),
      ...(tab === 'screen' && previewMode === 0 ? previewStatus.items : [])])];
    // Keep the heartbeat well inside the board's 6.5 s timeout.
    const period = mode === 0 || tiles.length ? status.interval*1000 : 2000;
    const heartbeat = period === 5000 ? 2500 : period;
    let sampleTick = 0;
    let packet: Uint8Array | undefined;
    let readings: Uint8Array | undefined;
    localStorage.setItem('idleTheme', Array.isArray(theme) ? '3' : String(theme));
    localStorage.setItem('idleMode', selectedMode);
    localStorage.setItem('idleSeconds', String(seconds));
    let disposed = false;
    async function tick() {
      const link = radio.current;
      try {
        const m = await api.get('/metrics', undefined, requested) as Metrics;
        if (disposed) return;
        setMetrics(m);
        onReadings(m);
        const now = new Date();
        if (state === 'on' && link && model) {
          if (sampleTick++ % (period / heartbeat) === 0) {
            if (mode === 0) packet = statusPacket(status, now, m);
            readings = readingsPacket(m, rgb565(colors.accent));
          }
          await link.sync(buttons, Uint8Array.of(1, m.cpu, m.ram, now.getHours(), now.getMinutes(), typeof mode === 'number' ? mode :
            activeFrame?.pixels ? 3 : activeFrame?.failed ? 5 : 4, seconds), {
            canvas: typeof mode === 'string' ? { key:mode, pixels:activeFrame?.pixels, interactive,
              gesture: points => gesture.current(points), status: message => {
                if (radio.current === link) setCanvasStatus(message);
              } } : undefined,
            ...colors, theme, layout, pageCount, grid, brightness, sensitivity, readings, status: packet, font: font?.data ?? null,
            fontStatus: message => { if (radio.current === link) setFontStatus(message); },
          });
          if (!disposed && radio.current === link && link.matches(buttons, pageCount, grid)) {
            setSynced(buttons);
            if (confirmed.current !== link) {
              confirmed.current = link;
              void updateName(link);
              if (link.deviceId) {
                rediscoverBle.current = false;
                remembered.current = link;
                localStorage.setItem('known.ble', link.deviceId);
                localStorage.setItem('known.model.ble', String(model.id));
              }
              if (manualLink.current === link) {
                const serial = transport === 'serial';
                void api.get(serial ? '/remember-port' : '/remember-ble').then(saved => {
                  if (!saved) throw Error('Missing device identity');
                  if (serial) {
                    localStorage.setItem('known.serial', 'yes');
                    localStorage.setItem('known.model.serial', String(model.id));
                  }
                }).catch(() => {
                  if (radio.current === link) setNotice('Could not save the device for auto-connect.');
                });
              }
            }
          }
        }
      } catch (error) {
        if (disposed) return;
        setMetrics(undefined);
        onReadings({});
        if (link && link === radio.current) {
          if (error instanceof SyncError) setManualStop(true);
          stop(error instanceof SyncError ? error.message : 'Disconnected because status transmission failed.');
        }
      }
    }
    void tick();
    const timer = setInterval(tick, heartbeat);
    return () => { disposed = true; clearInterval(timer); };
  }, [activeFrame, interactive, gesture, api, buttons, pageCount, grid, previewMetrics, onReadings, status, previewStatus, previewMode, tab, selectedMode, mode, seconds, brightness, sensitivity, state, colors, transport, theme, layout, font, model]);

  return <>
    <aside>
      <strong className="brand"><img src={appIcon} width="36" height="36" alt=""/><span>{defaultDeviceName}</span></strong>
      <nav aria-label={t("Navigation")} inert={updating}>
        <button aria-pressed={tab === 'edit'} onClick={() => setTab('edit')}>{t("Edit buttons")}</button>
        <button aria-pressed={tab === 'screen'} onClick={() => setTab('screen')}>{t("Display settings")}</button>
        <button aria-pressed={tab === 'plugins'} onClick={() => setTab('plugins')}>{t('Plugins')}</button>
        <button aria-pressed={tab === 'firmware'} onClick={() => setTab('firmware')}>{t('Firmware')}</button>
        <button aria-pressed={tab === 'ble'} onClick={() => setTab('ble')}>{t("BLE name")}</button>
        <button aria-pressed={tab === 'settings'} onClick={() => setTab('settings')}>{t('Settings')}</button>
      </nav>
      {model && <small>{model.hardware}<br/>{layout & 1 ? model.height : model.width} × {layout & 1 ? model.width : model.height}</small>}
      <section inert={updating} className="connection" aria-label={t("Connection")}>
        <h2>{t("Connection")}</h2>
        <span>{state === 'on' ? (transport === 'serial' ? t("● USB connected") : t("● BLE connected")) : state === 'busy' ? t("Connecting") : t("Disconnected")}</span>
        <div className="controls">
          <label>{t('Device model')}<select value={model?.id ?? ''} disabled={state !== 'off'} onChange={e => {
            const chosen = selectedModel(e.target.value);
            if (!chosen) return;
            localStorage.setItem('deckModel', String(chosen.id));
            setModel(chosen);
            setNotice('');
            setManualStop(false);
          }}>
            <option value="" disabled>{t('Choose a model')}</option>
            {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select></label>
          <label>{t("Connection type")}<select disabled={state !== 'off'} value={transport} onChange={e => { setManualStop(false); setNotice(''); setTransport(e.target.value as TransportKind); }}>
            <option value="ble">{t("Bluetooth LE")}</option>
            <option value="serial">{t("USB cable")}</option>
          </select></label>
          <label className="automatic"><input type="checkbox" checked={auto} onChange={e => {
            const checked = e.target.checked;
            localStorage.setItem('autoConnect', checked ? 'on' : 'off');
            setAuto(checked);
            if (checked) setManualStop(false);
            else if (state === 'busy' && automatic.current) stop('Auto-connect stopped.');
            else if (state === 'off' && !manualStop) setNotice('');
          }}/>{t("Auto-connect")}</label>
          <button disabled={(!ready || !model) && state === 'off'} onClick={() => {
            if (state === 'off') void connect();
            else { setManualStop(true); stop('Disconnected.'); }
          }}>
            {state === 'off' ? (transport === 'serial' ? t("Connect USB") : t("Connect BLE")) : state === 'busy' ? t("Cancel") : t("Disconnect")}</button>
          {state === 'on' && <button onClick={() => setPaused(!paused)}>{paused ? t("Resume actions") : t("Pause actions")}</button>}
        </div>
        <div className="connection-details" key={code ? "code" : searching ? "search" : state}>
          {state === 'busy' && metrics?.pairing && !code && <div className="controls">
            <input aria-label="Windows Bluetooth PIN" placeholder="Bluetooth PIN" maxLength={6} value={typed} onChange={e => setTyped(e.target.value)}/>
            <button disabled={!/^\d{6}$/.test(typed)} onClick={() => {
              void api.get('/pin', undefined, typed).catch(() => stop('Try pairing again.'));
              setTyped('');
            }}>{t("Send PIN")}</button>
          </div>}
          {code && <div className="controls">
            <input aria-label={t("Device verification code")} placeholder={t("6-digit code")} inputMode="numeric" maxLength={6} value={typed} onChange={e => setTyped(e.target.value)}/>
            <button disabled={!/^\d{6}$/.test(typed)} onClick={() => {
              if (code !== typed) setManualStop(true);
              verify.current?.(code === typed); verify.current = null; setCode('');
            }}>{t("Verify device")}</button></div>}
          {searching && <fieldset className="controls devices">
            <legend aria-live="polite">{t('Devices found · {0}', metrics?.devices.length ?? 0)}</legend>
            {metrics?.devices.map(({ id, name }, index) => <button key={id} onClick={() => {
              const link = radio.current;
              setSearching(false);
              setNotice('Connecting. Check the Bluetooth pairing request.');
              void api.get('/bluetooth', undefined, id).catch(() => {
                if (link && radio.current === link) stop('Scan ended. Connect again.');
              });
            }}>{index + 1}. <bdi>{name}</bdi> · {id.slice(-6)}</button>)}
          </fieldset>}
          {legacy && <p>{t('Older firmware cannot confirm the model.')}</p>}
          <p role="status">{!model ? t('Choose a model before connecting.') : state === 'on' && synced !== buttons ? t("Syncing buttons · Actions paused") :
            !enabled && state === 'on' ? t("Editing · Actions paused") : paused && state === 'on' ? t("Device actions paused") : t(notice) || (state === 'on' && enabled ? t("Synced · Ready") : '')}</p>
        </div>
      </section>
    </aside>
    {tab === 'firmware' && (model ?
      <FirmwarePanel key={model.id} model={model.id} name={model.name} current={radio.current?.firmwareVersion}
        usb={transport === 'serial' && state === 'on' && !legacy && synced === buttons && !nameBusy}
        offline={transport === 'serial' && state === 'off'} busy={updating} setBusy={setUpdating} flash={flash}/> :
      <section className="panel"><h2>{t('Firmware')}</h2><p>{t('Choose a model before connecting.')}</p></section>)}
    <section className="panel preferences" hidden={tab !== 'settings'} aria-labelledby="settings-title">
      <h2 id="settings-title">{t('Settings')}</h2>
      <label>{t('Language')}<select value={language} onChange={e => changeLanguage(e.target.value)}>
        {Object.entries(languages).map(([code, name]) => <option lang={code} key={code} value={code}>{name}</option>)}
      </select></label>
      <p role="status">{languageError ? t('Could not save language settings.') : t('Language changes apply immediately and are saved for next time.')}</p>
    </section>
    <section className="panel device" hidden={tab !== 'screen'} aria-label={t("Display settings")}>
      <div>
        <div className="row">
          <h2>{t("Display settings")}</h2>
          {previewMode === 0 && <button aria-expanded={editingStatus} onClick={() => setEditingStatus(!editingStatus)}>
            {editingStatus ? t("← Back") : t("Edit PC status")}</button>}
        </div>
        {editingStatus && previewMode === 0 ?
          <StatusEditor status={previewStatus} change={setPreviewStatus}/> : <>
        <section className="settings-group">
          <h3>{t("Display & touch")}</h3>
          <div className="controls">
            <label>{t("Orientation")}<select value={previewLayout & 3} onChange={e =>
              setPreviewLayout((previewLayout & 4) | Number(e.target.value))}>
              {orientations.map((name, i) => <option key={name} value={i}>{t(name)}</option>)}
            </select></label>
            <label>{t("Swipe direction")}<select value={previewLayout >> 2} onChange={e =>
              setPreviewLayout((previewLayout & 3) | (Number(e.target.value) << 2))}>
              {gestures.map((name, i) => <option key={name} value={i}>{t(name)}</option>)}
            </select></label>
          </div>
          <div className="controls">
            <label>{t("Touch sensitivity")}<select value={previewSensitivity} onChange={e => setPreviewSensitivity(Number(e.target.value))}>
              {sensitivityLabels.map((label, i) => <option key={label} value={i+1}>{t(label)}</option>)}
            </select></label>
            <label className="deck-brightness">{t("Device brightness")} {previewBrightness}%
              <input type="range" min={10} max={100} step={5} value={previewBrightness}
                aria-label={t("Device brightness")} aria-valuetext={previewBrightness + '%'}
                onChange={e => setPreviewBrightness(e.target.valueAsNumber)}/>
            </label>
          </div>
        </section>
        <section className="settings-group">
          <h3>{t("Idle screen")}</h3>
          <div className="controls">
            <label>{t("Show")}<select value={previewMode === 0 ? '0' : previewKey} onChange={e => setPreviewMode(e.target.value)}>
              {modes.map((name, i) => <option key={name} value={i}>{t(name)}</option>)}
              {views.map(v => <option key={v.key} value={v.key}>{v.label}</option>)}</select></label>
            <label>{t("Idle delay")}<select value={previewSeconds} onChange={e => setPreviewSeconds(Number(e.target.value))}>
              {delays.map(n => <option key={n} value={n}>{t("{0}s", n)}</option>)}</select></label>
          </div>
        </section>
        <section className="settings-group">
          <h3>{t("Theme & button colors")}</h3>
          <div className="controls">
            <label>{t("Theme")}<select value={Array.isArray(previewTheme) ? 3 : previewTheme} onChange={e => {
              const index = Number(e.target.value);
              setPreviewTheme(index === 3
                ? parsePalette(localStorage.getItem('customPalette')) ?? (typeof previewTheme === 'number' ? themes[previewTheme] : previewTheme)
                : index);
            }}>
              {themeNames.map((name, i) => <option key={name} value={i}>{t(name)}</option>)}
            </select></label>
          </div>
          {Array.isArray(previewTheme) && <fieldset className="controls colors palette">
            <legend>{t("Custom theme")}</legend>
            {swatches.map((name, i) => <label key={name}>{t(name)}
              <input type="color" value={hexColor(previewTheme[i])} onChange={e => {
                const next = [...previewTheme];
                next[i] = rgb565(e.target.value);
                setPreviewTheme(next);
              }}/>
            </label>)}
            <small>{t("Requires updated firmware.")}</small>
          </fieldset>}
          <label className="automatic"><input type="checkbox" checked={!!draft}
            onChange={e => setDraft(e.target.checked ? custom ?? savedColors(previewTheme) : null)}/>
            {t("Override button colors on all pages")}
          </label>
          {draft && <div className="controls colors">
            {colorKeys.map(key => <label key={key}>{t(colorLabels[key])}
              <input type="color" value={draft[key]} onChange={e => setDraft({ ...draft, [key]: e.target.value })}/>
            </label>)}
            <button onClick={() => setDraft(buttonColors(previewTheme))}>{t("Copy theme colors")}</button>
          </div>}
        </section>
        </>}
        <div className="controls">
          <button className="primary" disabled={!changed || fontBusy} onClick={applyScreen}>{t("Apply settings")}</button>
          <button disabled={!changed || fontBusy} onClick={() => {
            setFontError('');
            setPreviewFont(font);
            setPreviewLayout(layout);
            setPreviewTheme(theme);
            setDraft(custom);
            setPreviewStatus(status);
            setPreviewMode(selectedMode);
            setPreviewSensitivity(sensitivity);
            setPreviewBrightness(brightness);
            setPreviewSeconds(seconds);
          }}>{t("Cancel")}</button>
        </div>
      </div>
      <div>
        <h2>{t("Preview ·")} {t(orientations[previewLayout & 3])}</h2>
        <div className="controls">
          <div className="sample" style={{ background: sampleColors.background }}>
            <span style={{ background: sampleColors.button }}><img width="42" height="42" alt={t("PC control preview")} src={sample}/></span>
          </div>
          <small>{draft ? t("Custom button colors") : t("Theme applied to all pages")}</small>
        </div>
        {previewMode !== 2 && <div className="controls font-picker">
          <label>{t("Clock & metrics font")}<select disabled={fontBusy} value={previewFont ? 'current' : 'default'}
            onChange={e => {
              const key = e.target.value;
              setFontError('');
              if (key === 'default') setPreviewFont(null);
              else if (key === 'file') fontFile.current?.click();
              else if (key !== 'current') void chooseFont(fonts[Number(key)]);
            }}>
            <option value="default">{t("Default font")}</option>
            {previewFont && <option value="current">{previewFont.name}</option>}
            <option value="file">{t("Open font file…")}</option>
            {fonts.map((item,i) => <option key={item.postscriptName} value={i}>{item.fullName}</option>)}
          </select></label>
          <input hidden ref={fontFile} type="file" accept=".ttf,.otf" onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void chooseFont(file);
          }}/>
          <button disabled={fontBusy} onClick={listFonts}>{fonts.length ? t("Refresh list") : t("Load system fonts")}</button>
          <small role="status">{fontBusy ? t("Reading fonts…") : t(fontError) ||
            (font === previewFont ? t(fontStatus) : t("Preview · Apply settings to save."))}</small>
        </div>}
        {typeof mode === 'string' && state === 'on' && canvasStatus && <p role="status">{canvasStatus}</p>}
        {views.some(v => v.key === previewMode && v.interactive) && <p>{t('Hold the screen to return to buttons.')}</p>}
        {previewMode === 2 ? <Photo key={Number(portrait)} portrait={portrait}/> : <canvas className="preview" ref={preview} role="img" width={portrait ? 240 : 320} height={portrait ? 320 : 240}/>}
        <p>{t("Closing the window keeps Manager running in the tray. The first tap wakes the device.")}</p>
      </div>
    </section>
    <section className="panel" hidden={tab !== 'ble'} aria-labelledby="ble-title">
      <h2 id="ble-title">{t("BLE name")}</h2>
      <p>{t("This name appears in Bluetooth scans. Choose a distinct name for each device.")}</p>
      {state !== 'on' || synced !== buttons
        ? <p role="status">{state === 'off' ? t("Connect via USB or BLE on the left.")
          : t("You can rename the device after it connects and syncs.")}</p>
        : <div className="controls broadcast settings-group">
          <label>{t("Device name ·")} {nameDraft === defaultDeviceName ? t("Default name") : new TextEncoder().encode(nameDraft).length + t("/18 bytes")}
            <input value={nameDraft} disabled={nameBusy} placeholder={t("e.g. Studio")} maxLength={defaultDeviceName.length}
              onChange={e => { setNameDraft(e.target.value); setNameStatus(''); }}/>
          </label>
          <button disabled={nameBusy || !validBroadcastName(nameDraft) || nameDraft === savedName}
            onClick={() => { if (radio.current) void updateName(radio.current, nameDraft); }}>{t("Save name")}</button>
          <button disabled={nameBusy} onClick={() => { setNameDraft(defaultDeviceName); setNameStatus(''); }}>{t("Default name")}</button>
          <span role="status">{nameBusy ? t("Checking device…") : nameDraft && !validBroadcastName(nameDraft)
            ? t("Use up to 18 UTF-8 bytes with no leading or trailing spaces.") : t(nameStatus)}</span>
        </div>}
    </section>
  </>;
}
