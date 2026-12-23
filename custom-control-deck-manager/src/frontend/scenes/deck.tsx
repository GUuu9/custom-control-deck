import { importButtonIcon } from '../utils/icon.ts';
import type { Catalog, Visual } from '../../shared/pluginSdk.ts';
import { keys as shortcutKeys, modifiers, shortcutLabel } from '../../shared/shortcut.ts';
import { models, selectedModel } from '../utils/models.ts';
import { defaultLanguage, pluginText, t, setLanguage, type Language } from '../../shared/language.ts';
import { PluginEditor, PluginActions } from './pluginEditor.tsx';
import { displays, displayText, keys, type Display, type Readings } from '../../shared/status.ts';
import { colonOffset } from '../utils/clockFont.ts';
import { art } from '../utils/dashboardArt.ts';
import { iconFor } from '../utils/radio.ts';
import { Panel, type ManagerTab, loadTheme, loadColors, loadLayout } from "./panel.tsx";
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDi } from '../core/di/diProvider.tsx';
import { executionMessage, controls, type Control, activePages, pageLimit, legacySlots, type ButtonInfo } from '../../shared/deck.ts';
import { buttonColors } from '../utils/theme.ts';
import { controlIcon, pluginIcon, shortcutIcon } from '../utils/controlIcon.ts';

const controlGroups = {
  'Audio': ['volume', 'louder', 'quieter', 'mute'],
  'Media': ['previousTrack', 'playPause', 'nextTrack'],
  'Display & windows': ['brightness', 'brighter', 'dimmer', 'overview'],
  'Wireless': ['wifi', 'bluetooth'],
} satisfies Record<string, Control[]>;
const displayGroups = {
  'Time & power': ['clock', 'battery'],
  'System': ['cpu', 'temperature', 'gpu', 'ram', 'disk'],
  'Network': ['down', 'up'],
} satisfies Record<string, Display[]>;
const functionTabs = [['app', 'App or file'], ['pc', 'PC controls'], ['shortcut', 'Keys'], ['display', 'Info'], ['plugin', 'Plugins']] as const;
type Category = typeof functionTabs[number][0];

function InfoTile({ item, data, accent, customIcon }: { customIcon?: string; item: Display; data: Readings; accent: string }) {
  const icon = item === 'clock' ? 9 : item === 'battery' && data.charging ? 8 : keys.indexOf(item);
  const src = useMemo(() => {
    if (customIcon) return customIcon;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 38;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = accent;
    for (let i=0; i<38*38; i++) {
      const byte = art[(colonOffset+icon*1444+i)>>1];
      ctx.globalAlpha = (i%2 ? byte&15 : byte>>4)/15;
      ctx.fillRect(i%38, Math.floor(i/38), 1, 1);
    }
    return canvas.toDataURL();
  }, [icon, accent, customIcon]);
  return <span className="info-tile" title={t(displays[item])}>
    {src && <img src={src} alt=""/>}
    {displayText(item, data, new Date())}
  </span>;
}

type Picked = { file: string; token: string; icon?: string };
type Draft = ButtonInfo & { token?: string; sourceId?: number };
export function Deck({ initialLanguage = defaultLanguage }: { initialLanguage?: Language } = {}) {
  const { api } = useDi().instances;
  const [language, setLocale] = useState(initialLanguage);
  const [languageError, setLanguageError] = useState(false);
  useEffect(() => {
    document.documentElement.lang = language;
    let disposed = false;
    void api.get('/language', undefined, language).catch(() => {
      if (!disposed) setLanguageError(true);
    });
    return () => { disposed = true; };
  }, [api, language]);
  function changeLanguage(value: string) {
    setLanguageError(false);
    setLocale(setLanguage(value));
    try { localStorage.setItem('language', value); }
    catch { setLanguageError(true); }
  }
  const [tab, setTab] = useState<ManagerTab>('edit');
  const [buttons, setButtons] = useState<ButtonInfo[]>([]);
  const [catalog, setCatalog] = useState<Catalog>({plugins:[],settings:{}});
  const [visuals, setVisuals] = useState<Record<string,Visual>>({});
  useEffect(() => {
    let active = true;
    void api.get('/plugins', undefined, {op:'list'}).then(value => {
      if (active) setCatalog(value as Catalog);
    }).catch(() => setMessage(t('Check your plugin settings.')));
    return () => { active = false; };
  }, [api]);
  useEffect(() => {
    const refs = [...new Set(buttons.flatMap(b => b.plugin ? [b.plugin] : []))];
    if (!refs.length) { setVisuals({}); return; }
    let active = true;
    let timer: number;
    async function refresh() {
      try {
        const next: Record<string,Visual> = {};
        // Keep each reply below IPC's 64 KiB even for full-size icon paths.
        for (let i=0; active && i<refs.length; i+=48) {
          Object.assign(next, await api.get('/plugins',undefined,{op:'visuals',refs:refs.slice(i,i+48)}));
        }
        if (active) setVisuals(old => JSON.stringify(old) === JSON.stringify(next) ? old : next);
      } catch { /* Keep the last confirmed icons during IPC interruptions. */ }
      if (active) timer = window.setTimeout(refresh,1000);
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  },[api,buttons,catalog]);
  function buttonName(button?: ButtonInfo) {
    if (!button) return '';
    if (button.plugin) {
      const p = catalog.plugins.find(p => p.id === button.plugin?.split('.')[0]);
      if (!p) return button.file;
      return button.file.split(' · ').map(part => pluginText(p, part)).join(' · ');
    }
    return button.control || button.display ? t(button.file) : button.file;
  }
  const [model, setModel] = useState(() => selectedModel(localStorage.getItem('deckModel')));
  const [deviceSlots, setDeviceSlots] = useState<number>();
  const [storedPages, setStoredPages] = useState(1);
  const [draftPages, setPageCount] = useState<number>();
  const [layout, setLayout] = useState(loadLayout);
  const [theme, setTheme] = useState(loadTheme);
  const [custom, setCustom] = useState(() => loadColors(theme));
  const colors = useMemo(() => custom ?? buttonColors(theme), [custom, theme]);
  const themed = useMemo(() => (b: Draft) => b.shortcut ? { ...b, icon: shortcutIcon(colors) } : b.plugin ? { ...b, icon: pluginIcon(b.plugin, colors, visuals[b.plugin]) }
    : b.control ? { ...b, icon: controlIcon(b.control, colors) } : b, [colors,visuals]);
  const themedButtons = useMemo(() => buttons.map(themed), [buttons, themed]);
  const [category, setCategory] = useState<Category>();
  const [readings, setReadings] = useState<Readings>({});
  const [selectedId, setId] = useState(1);
  const [changes, setChanges] = useState(new Map<number, Draft | null>());
  const [drag, setDrag] = useState<number>();
  const [over, setOver] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const screen = model ?? models[0];
  const tall = !!(layout & 1);
  const width = tall ? screen.height : screen.width;
  const height = tall ? screen.width : screen.height;
  const profile = deviceSlots === 0 ? models[0] : screen;
  const grid = tall ? profile.portrait : profile.landscape;
  const { cols, rows } = grid;
  const perPage = cols * rows;
  const available = deviceSlots === 0 ? legacySlots : deviceSlots;
  const maxPages = pageLimit(perPage, available);
  const capacity = maxPages * perPage;
  const syncedButtons = useMemo(() => themedButtons.filter(b => b.id <= capacity), [themedButtons, capacity, grid]);
  const savedPages = activePages(storedPages, syncedButtons, perPage, capacity);
  const preview = new Map<number, Draft>(themedButtons.map(button => [button.id, button]));
  for (const [slot, draft] of changes) {
    if (draft) preview.set(slot, themed(draft));
    else preview.delete(slot);
  }
  const visible = [...preview.keys()].filter(slot => slot <= capacity);
  const pageCount = Math.max(Math.min(draftPages ?? savedPages, maxPages), Math.ceil(Math.max(1, ...visible) / perPage));
  const id = Math.min(selectedId, pageCount * perPage);
  // Mirror Layout::grid in the firmware, including the indicator rail.
  const areaW = width - (pageCount > 1 && (layout & 4) ? 12 : 0);
  const areaH = height - (pageCount > 1 && !(layout & 4) ? 20 : 0);
  const side = deviceSlots === 0
    ? Math.floor(Math.min((areaW-2)/cols, (areaH-2)/rows)) - 6
    : grid.side;
  const pitch = side + 6;
  const left = Math.floor((areaW - cols*pitch + 6)/2);
  const top = Math.floor((areaH - rows*pitch + 6)/2);
  const page = Math.floor((id - 1) / perPage);
  const strip = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<{ owner: HTMLElement; timer: number } | null>(null);
  const swipeStart = useRef<number | null>(null);
  const imagePicker = useRef<HTMLInputElement>(null);
  const current = buttons.find(b => b.id === id);
  const dirty = changes.size > 0 || pageCount !== savedPages;
  const locked = busy || !ready;
  const lastPageEmpty = !visible.some(slot => slot > (pageCount-1)*perPage);
  const draft: Draft = preview.get(id) ?? { id, file: '' };
  const { control, file, display, plugin, shortcut } = draft;
  const combo = shortcut?.split('+') ?? [];
  const mainKey = combo.pop() ?? '';
  function bindKey(key: string, mods: string[]) {
    const shortcut = [...modifiers.filter(m => mods.includes(m)), key].join('+');
    edit({ id, shortcut, file: shortcutLabel(shortcut) });
  }
  const assigned = shortcut ? 'shortcut' : plugin ? 'plugin' : display ? 'display' : control ? 'pc' : 'app';
  const selected = category ?? assigned;

  function stage(next: Map<number, Draft | null>, slot: number, value: Draft | null) {
    const saved = buttons.find(b => b.id === slot);
    const unchanged = !value ? !saved : !value.token && value.display === saved?.display &&
      value.customIcon === saved?.customIcon && value.shortcut === saved?.shortcut && value.plugin === saved?.plugin && value.control === saved?.control && value.file === saved?.file &&
      (value.sourceId ?? slot) === slot;
    if (unchanged) next.delete(slot);
    else next.set(slot, value);
  }

  function edit(value: Draft | null) {
    setCategory(undefined);
    const next = new Map(changes);
    stage(next, id, value && value !== current && !('customIcon' in value) ?
      { ...value, customIcon:draft.customIcon } : value);
    setChanges(next);
    setMessage('');
  }

  async function selectImage(image: File) {
    if (locked) return;
    setBusy(true);
    try { edit({ ...draft, customIcon:await importButtonIcon(image) }); }
    catch { setMessage(t('Choose a valid PNG, JPEG or WebP image up to 10 MB.')); }
    finally { setBusy(false); }
  }

  function turnPage(index: number) {
    if (index >= 0 && index < pageCount && index !== page) choose(id + (index - page) * perPage);
  }

  useEffect(() => {
    const row = strip.current;
    const card = row?.children[page];
    if (!row || !(card instanceof HTMLElement) || tab !== 'edit') return;
    row.scrollTo({ left: card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [page, pageCount, layout, tab, model]);

  useEffect(() => {
    const row = strip.current;
    if (!row || locked || tab !== 'edit' || pageCount < 2) return;
    function settled() {
      if (!row || !row.clientWidth) return;
      const center = row.scrollLeft + row.clientWidth / 2;
      const index = Array.from(row.children).findIndex(card => card instanceof HTMLElement &&
        Math.abs(card.offsetLeft + card.offsetWidth / 2 - center) < 3);
      turnPage(index);
    }
    row.addEventListener('scrollend', settled);
    return () => row.removeEventListener('scrollend', settled);
  }, [id, pageCount, perPage, locked, tab]);

  function cancelTurn(owner?: HTMLElement) {
    const pending = hoverTimer.current;
    if (!pending || (owner && pending.owner !== owner)) return;
    window.clearTimeout(pending.timer);
    hoverTimer.current = null;
  }

  function hoverPage(index: number, owner: HTMLElement) {
    if (hoverTimer.current?.owner === owner) return;
    cancelTurn();
    if (drag && index !== page) {
      hoverTimer.current = { owner, timer: window.setTimeout(() => turnPage(index), 400) };
    }
  }

  useEffect(() => () => cancelTurn(), [page]);

  function endDrag() {
    cancelTurn();
    setDrag(undefined);
    setOver(undefined);
  }

  function drop(slot: number) {
    endDrag();
    if (locked || !drag || drag > capacity || drag === slot || !preview.has(drag)) return;
    const next = new Map(changes);
    for (const [from, to] of [[drag, slot], [slot, drag]]) {
      const item = preview.get(from);
      const sourceId = item && !item.control && !item.display && !item.plugin && !item.shortcut ? item.sourceId ?? from : undefined;
      stage(next, to, item ? { ...item, id: to, sourceId } : null);
    }
    setChanges(next);
    choose(slot);
  }

  function choose(slot: number) {
    setId(slot);
    setCategory(undefined);
    setMessage('');
  }
  async function load() {
    setReady(false);
    try {
      const result = await api.get('/deck') as (ButtonInfo & { hasCustomIcon?: boolean })[];
      // Keep each 64px PNG below the IPC message limit even with all slots in use.
      const list = await Promise.all(result.map(async ({ hasCustomIcon, ...b }) => {
        if (hasCustomIcon) {
          const image = await api.get('/icon', undefined, {id:b.id});
          if (typeof image !== 'string') throw Error('Missing button image');
          b.customIcon = image;
        }
        if (b.control || b.display || b.plugin || b.shortcut) return b;
        const icon = await api.get('/icon', undefined, b.id) as string | null;
        return icon ? { ...b, icon } : b;
      }));
      setStoredPages(Number(localStorage.getItem('deckPages')) || 1);
      setPageCount(undefined);
      setButtons(list);
      setMessage('');
      setReady(true);
    } catch {
      setMessage('Could not load settings. Check the settings file and run Manager in Electron.');
    }
  }
  useEffect(() => { void load(); }, []);
  async function action(path: '/pick' | '/run' | '/save') {
    if (locked) return;
    setMessage('');
    setBusy(true);
    try {
      if (path === '/pick') {
        // A moved draft still owns its original picker token.
        const reserved = new Set([...preview.values()].filter(b => b.token && b.id !== id).map(b => b.sourceId));
        let sourceId = 1;
        while (reserved.has(sourceId)) sourceId++;
        const choice = await api.get(path, undefined, sourceId) as Picked | null;
        if (choice) edit({ id, sourceId, ...choice });
      } else if (path === '/run') {
        setMessage(executionMessage(await api.get(path, undefined, { id })));
      } else {
        const updates = [];
        for (const [slot, item] of changes) {
          if (!item) {
            updates.push({ id: slot, clear: true });
            continue;
          }
          if (!item.control && !item.file) {
            choose(slot);
            setMessage(t('Check the target for button {0}.', slot));
            return;
          }
          const iconToken = item.customIcon ? await api.get('/icon', undefined, { id:slot, image:item.customIcon }) : null;
          if (item.customIcon && typeof iconToken !== 'string') throw Error('Icon upload failed');
          updates.push({ id: slot, ...(iconToken ? {iconToken} : {}), ...(item.shortcut ? { shortcut: item.shortcut } : item.plugin ? { plugin: item.plugin } : item.display ? { display: item.display } : item.control
            ? { control: item.control } : { token: item.token ?? null, sourceId: item.sourceId ?? slot }) });
        }
        if (updates.length) await api.get(path, undefined, updates);
        if (pageCount !== savedPages) {
          localStorage.setItem('deckPages', String(pageCount));
          setStoredPages(pageCount);
        }
        setPageCount(undefined);
        setButtons([...preview.values()].map(({ token, sourceId, ...button }) => button));
        setChanges(new Map());
        setMessage(t('Pages saved · {0}', pageCount));
      }
    } catch {
      if (path === '/save') setMessage('Could not save. Check the selected file and its permissions, then try again.');
      else setMessage(path === '/run' && control ? 'Control failed. Check device support and permissions.'
        : 'Check the file location, format and permissions.');
    } finally { setBusy(false); }
  }
  return <main>
    <article>
      <Panel plugins={catalog.plugins} language={language} changeLanguage={changeLanguage} languageError={languageError}
        layout={layout} setLayout={setLayout} tab={tab} setTab={setTab} onExecution={setMessage}
        previewMetrics={[...preview.values()].map(b => b.display).filter(Boolean).join(',')} onReadings={setReadings}
        model={model} setModel={setModel} grid={grid} setDeviceSlots={setDeviceSlots} pageCount={savedPages} buttons={syncedButtons} theme={theme} setTheme={setTheme} colors={colors}
        custom={custom} setCustom={setCustom} ready={ready} enabled={!locked && !dirty}/>
      <section className="panel plugin-manager" hidden={tab !== 'plugins'} aria-label={t('Plugins')}>
        <PluginEditor catalog={catalog} update={setCatalog} locked={locked} dirty={dirty}/>
      </section>
      <div className="layout" hidden={tab !== 'edit'}>
        <section>
          <div className="row"><h2>{t("Deck preview")}</h2><small>{visible.length} / {pageCount * perPage} {t("assigned")} · {t('Page limit {0}', maxPages)}</small></div>
          <div className="row">
            <small>{t('{0} columns × {1} rows · {2}px buttons', cols, rows, side)}</small>
            <small>{deviceSlots === undefined ? t('Profile limit · {0} buttons', capacity) : t('Device limit · {0} buttons', capacity)}</small>
          </div>
          {preview.size > visible.length && <p role="status">{t('{0} assignments are outside this profile and kept on this PC.', preview.size - visible.length)}</p>}
          <div className="pages" role="group" aria-label={t("Edit pages")}>
            {Array.from({ length: pageCount }, (_, i) =>
              <button key={i} disabled={locked} aria-pressed={page === i}
                onDragEnter={event => hoverPage(i, event.currentTarget)} onDragLeave={event => cancelTurn(event.currentTarget)}
                onDragOver={event => { if (drag) event.preventDefault(); }}
                onClick={() => turnPage(i)}>{t('Page {0}', i + 1)}{[...changes.keys()].some(slot => Math.floor((slot - 1) / perPage) === i) && ' •'}</button>)}
            {pageCount < maxPages && <button disabled={locked} aria-label={t("Add page")} onClick={() => {
              setPageCount(pageCount + 1);
              choose(pageCount * perPage + 1);
            }}>{t("＋ Add")}</button>}
            {pageCount > 1 && <button disabled={locked || !lastPageEmpty}
              aria-label={t('Delete page {0}', pageCount)} title={lastPageEmpty ? t("Delete last empty page") : t("Clear the last page first.")}
              onClick={() => {
                setPageCount(pageCount - 1);
                choose(page === pageCount - 1 ? (pageCount - 2) * perPage + 1 : id);
              }}>{t('− Page {0}', pageCount)}</button>}
          </div>
          <div ref={strip} className="preview-strip" data-multiple={pageCount > 1}
            style={{ overflowX: locked ? 'hidden' : 'auto' }}
            onPointerDown={event => {
              swipeStart.current = null;
              if (locked || pageCount < 2 || event.pointerType !== 'mouse' || event.button !== 0 ||
                  (event.target as Element).closest('[draggable=true]')) return;
              swipeStart.current = event.clientX;
            }}
            onPointerMove={event => {
              if (swipeStart.current !== null && event.buttons === 1 &&
                  Math.abs(event.clientX - swipeStart.current) > 8) event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerCancel={() => { swipeStart.current = null; }}
            onPointerUp={event => {
              const start = swipeStart.current;
              swipeStart.current = null;
              if (start !== null && Math.abs(event.clientX - start) > 36) turnPage(page + Math.sign(start - event.clientX));
            }}>
            {Array.from({ length: pageCount }, (_, previewPage) => (
              <div className={layout & 1 ? 'grid portrait' : 'grid'} key={previewPage}
                data-vertical-pages={pageCount > 1 && !!(layout & 4)} role="group" aria-label={t('Page {0}', previewPage + 1)} style={{ background: colors.background, aspectRatio: width + "/" + height }}
                onDragEnter={event => hoverPage(previewPage, event.currentTarget)}
                onDragLeave={event => {
                  if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) cancelTurn(event.currentTarget);
                }}>
                {Array.from({ length: perPage }, (_, index) => {
                  const slot = previewPage * perPage + index + 1;
                  const item = preview.get(slot);
                  const icon = item?.file && iconFor(item);
                  return <button key={slot} draggable={!locked && !!item} data-over={over === slot}
                    title={item ? t("Drag to another slot to move or swap") : undefined}
                    onDragStart={event => {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('application/x-deck-slot', String(slot));
                      setDrag(slot);
                    }}
                    onDragEnd={endDrag}
                    onDragOver={event => {
                      if (!drag || locked) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      setOver(slot === drag ? undefined : slot);
                    }}
                    onDragLeave={() => setOver(undefined)}
                    onDrop={event => { event.preventDefault(); drop(slot); }}
                    style={{ background: colors.button, width: side * 100 / width + '%',
                      left: (left + index % cols * pitch) * 100 / width + '%',
                      top: (top + Math.floor(index / cols) * pitch) * 100 / height + '%' }}
                    disabled={locked} aria-pressed={slot === id}
                    aria-label={t('Button {0} ', slot) + (buttonName(item) || t("Empty button")) + (changes.has(slot) ? t(" (modified)") : '')} onClick={() => choose(slot)}>
                    <small>{String(slot).padStart(2, '0')}{changes.has(slot) && ' •'}</small>
                    {item?.display ? <InfoTile customIcon={item.customIcon} item={item.display} data={readings} accent={colors.accent}/> : icon ? <img src={icon} alt="" style={{ width: Math.min(80, 6400/side) + "%" }}/> : <b>+</b>}
                  </button>;
                })}
                {pageCount > 1 && <div className="page-bars" aria-hidden="true"
                  style={layout & 4 ? { width: 1200/width + '%' } : { height: 2000/height + '%' }}>
                  {Array.from({ length: pageCount }, (_, i) => <span key={i} className={i === previewPage ? 'current' : ''}/>)}
                </div>}
              </div>
            ))}
          </div>
          <p>{dirty ? t("Device actions are paused until you save or discard changes.") : pageCount > 1 ? t("Swipe left or right, or hold a button over the next page to move it.") : t("Save changes to all pages at once.")}</p>
          <div className="controls">
            <button className="primary" disabled={locked || !dirty} onClick={() => action('/save')}>
              {t("Save all")}{changes.size > 0 && t(' ({0})', changes.size)}
            </button>
            <button disabled={locked || !dirty} onClick={() => {
              if (confirm(t("Discard changes on all pages?"))) {
                setChanges(new Map());
                setPageCount(undefined);
                choose(Math.min(id, savedPages * perPage));
              }
            }}>{t("Discard all")}</button>
          </div>
        </section>
        <section className="panel">
          <div className="row"><h2>{t("Button")} {String(id).padStart(2, '0')}</h2><small>{changes.has(id) ? (changes.get(id) ? t("Unsaved") : t("To remove")) : current ? t("Assigned") : t("Empty")}</small></div>
          <div className="function-tabs" role="tablist" aria-label={t("Button action")}>
            {functionTabs.map(([key, title]) => (
              <button key={key} id={`function-${key}`} role="tab" disabled={locked}
                aria-selected={selected === key} aria-controls="function-panel"
                tabIndex={selected === key ? 0 : -1} onClick={() => setCategory(key)}
                onKeyDown={event => {
                  const tab = event.currentTarget;
                  const list = tab.parentElement!;
                  const next = event.key === 'ArrowRight' ? tab.nextElementSibling ?? list.firstElementChild
                    : event.key === 'ArrowLeft' ? tab.previousElementSibling ?? list.lastElementChild
                    : event.key === 'Home' ? list.firstElementChild
                    : event.key === 'End' ? list.lastElementChild : null;
                  if (next instanceof HTMLButtonElement) {
                    event.preventDefault();
                    next.focus();
                    next.click();
                  }
                }}>{t(title)}</button>
            ))}
          </div>
          <div role="tabpanel" id="function-panel" aria-labelledby={`function-${selected}`}>
            {selected === 'shortcut' ? <>
              <label>{t('Key')}<select disabled={locked} value={mainKey} onChange={e => bindKey(e.target.value, combo)}>
                <option value="" disabled>{t('Choose a key')}</option>
                {shortcutKeys.map(key => <option key={key}>{key}</option>)}
              </select></label>
              <div className="key-modifiers">
                {modifiers.map(mod => <label key={mod} className="automatic">
                  <input type="checkbox" disabled={locked || !mainKey} checked={combo.includes(mod)}
                    onChange={e => bindKey(mainKey, e.target.checked ? [...combo, mod] : combo.filter(m => m !== mod))}/>
                  {mod === 'Meta' ? '⌘ / Win' : mod === 'Alt' ? 'Alt / ⌥' : mod}
                </label>)}
              </div>
              {shortcut && <p><kbd>{shortcutLabel(shortcut)}</kbd></p>}
              <p>{t('Sent to the active app. On Mac, allow Accessibility and Automation.')}</p>
            </> : selected === 'plugin' ? <PluginActions plugins={catalog.plugins} key={id} value={plugin} locked={locked} manage={() => setTab('plugins')}
              select={(plugin, file) => edit({ id, plugin, file })}/> : selected === 'display' ? <>
              <label>{t("Display item")}<select disabled={locked} value={display ?? ''} onChange={e => {
                const key = e.target.value as Display;
                edit({ id, display: key, file: displays[key] });
              }}>
                <option value="" disabled>{t("Choose an item")}</option>
                {Object.entries(displayGroups).map(([label, items]) => (
                  <optgroup key={label} label={t(label)}>
                    {items.map(key => <option key={key} value={key}>{t(displays[key])}</option>)}
                  </optgroup>
                ))}
              </select></label>
              <p>{t("Display only. Swipe to change pages.")}</p>
              {display && display !== 'clock' && <p>{t("Unavailable or pending values appear as --.")}</p>}
              {(display === 'down' || display === 'up') && <p>{t("K means KB/s and M means MB/s.")}</p>}
            </> : selected === 'pc' ? <>
              <label>{t("PC action")}<select disabled={locked} value={control ?? ''} onChange={e => {
                const key = e.target.value as Control;
                edit({ id, control: key, file: controls[key] });
              }}>
                <option value="" disabled>{t("Choose an action")}</option>
                {Object.entries(controlGroups).map(([label, items]) => (
                  <optgroup key={label} label={t(label)}>
                    {items.map(key => <option key={key} value={key}>{t(controls[key])}</option>)}
                  </optgroup>
                ))}
              </select></label>
              {control && <p>{control === 'volume' || control === 'brightness'
                ? t("Tap to open the slider. Release to apply. Requires updated firmware.")
                : control === 'louder' || control === 'quieter'
                ? t("Tap to adjust one step or hold for the volume slider. Some HDMI and DisplayPort outputs are unsupported.")
                : control === 'bluetooth'
                ? t("Turning off Bluetooth disconnects BLE devices and wireless input devices. Use USB or PC settings to turn it back on.")
                : control === 'wifi'
                ? t("Turning off Wi-Fi disconnects the current wireless network.")
                : control === 'overview'
                ? t("Opens Mission Control (Control + ↑) on Mac or Task View (Win + Tab) on Windows.")
                : control === 'playPause' || control === 'previousTrack' || control === 'nextTrack'
                ? t("Controls players that support media keys. Mac requires Accessibility permission.")
                : control === 'brighter' || control === 'dimmer'
                  ? t("Tap to adjust one step or hold for the built-in display slider. Mac brightness keys require Accessibility and Automation permissions.")
                  : t("Adjusts the default audio output. Some HDMI and DisplayPort outputs are unsupported.")}</p>}
            </> : <>
              <label>{t("Target")}<button disabled={locked} className="file" title={assigned === 'app' ? file : ''} onClick={() => action('/pick')}>
                {(assigned === 'app' && file) || t("Choose app or file")}　↗
              </button></label>
              <p>{t("Apps, PDFs, text, images and Office documents")}</p>
            </>}
          </div>
          {file && selected === assigned && <div className="icon-picker">
            <input ref={imagePicker} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={event => {
              const image = event.target.files?.[0];
              event.target.value = '';
              if (image) void selectImage(image);
            }}/>
            {draft.customIcon && <img src={draft.customIcon} alt="" style={{ background:colors.button }}/>}
            <button disabled={locked} onClick={() => imagePicker.current?.click()}>
              {draft.customIcon ? t('Change icon') : t('Choose custom icon')}
            </button>
            {draft.customIcon && <button disabled={locked} onClick={() => edit({ ...draft, customIcon:undefined })}>{t('Use default icon')}</button>}
          </div>}
          {file && selected !== assigned && <p>{t('Current action ({0}) stays active until you choose another target.', buttonName(draft))}</p>}
          {selected !== 'display' && <button disabled={locked || !current || dirty || selected !== assigned}
            onClick={() => action('/run')}>{control === 'volume' || control === 'brightness' ? t("Read level") : plugin ? t('Run {0}', buttonName(draft)) : t("▷ Test action")}</button>}
          {changes.has(id) && <button disabled={locked} onClick={() => edit(current ?? null)}>{t("Undo changes to this button")}</button>}
          {current && changes.get(id) !== null && <button disabled={locked} onClick={() => {
            if (confirm(t("Clear this button on the next save? The original file will be kept."))) edit(null);
          }}>{t("Clear button")}</button>}
          <p role="status">{t(message)}</p>
          {!ready && message && <button onClick={() => void load()}>{t("Reload")}</button>}
        </section>
      </div>
    </article>
  </main>;
}
