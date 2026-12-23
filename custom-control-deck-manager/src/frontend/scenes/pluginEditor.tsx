import { pluginDescription, pluginText, t } from '../../shared/language.ts';
import { useState } from 'react';
import { executionMessage } from '../../shared/deck.ts';
import { lookup, type Plugin } from '../../shared/plugins.ts';
import { validValue, type Catalog, type Settings, type Values } from '../../shared/pluginSdk.ts';
import { shortcutLabel } from '../../shared/shortcut.ts';
import { useDi } from '../core/di/diProvider.tsx';

type Props = {
  locked: boolean; dirty: boolean;
  catalog: Catalog; update: (catalog: Catalog) => void;
};
type Configure = (input: Record<string,unknown>) => Promise<void>;

function PluginSettings({ plugin, saved, disabled, configure }: {
  plugin: Plugin; saved: Settings; disabled: boolean; configure: Configure;
}) {
  const [values, setValues] = useState<Values>(saved.values);
  const fields = plugin.fields ?? [];
  const invalid = fields.some(f => f.type !== 'password' && !validValue(f, values[f.id]));
  return <details>
    <summary>{t('Plugin settings')}</summary>
    {fields.map(field => {
      const { id, type } = field;
      const label = pluginText(plugin,field.label);
      const change = (value: string|number|boolean) => setValues(old => ({ ...old, [id]:value }));
      if (type === 'checkbox') return <label className="automatic" key={id}>
        <input type="checkbox" disabled={disabled} checked={!!values[id]} onChange={e => change(e.target.checked)}/>{label}
      </label>;
      return <label key={id}>{label}
        <input type={type} disabled={disabled} min={field.min} max={field.max} autoComplete="off"
          placeholder={saved.protected.includes(id) ? t('Enter to change') : ''}
          value={String(values[id] ?? '')} maxLength={512}
          onChange={e => change(type === 'number' && e.target.value ? Number(e.target.value) : e.target.value)}/>
        {saved.protected.includes(id) && <button disabled={disabled} onClick={() => {
          if (confirm(t('Remove the saved password?'))) void configure({ op:'settings', id:plugin.id, values:{ ...saved.values, [id]:'' } });
        }}>{t('Remove saved password')}</button>}
      </label>;
    })}
    {fields.length > 0 && <button disabled={disabled || invalid} onClick={() => {
      const input = { ...values };
      for (const field of fields) if (field.type === 'password' && !input[field.id]) delete input[field.id];
      void configure({ op:'settings', id:plugin.id, values:input });
    }}>{t('Save settings')}</button>}
    {plugin.probe && <button disabled={disabled} onClick={() => void configure({ op:'probe', id:plugin.id })}>{t('Test saved connection')}</button>}
  </details>;
}

export function PluginEditor({ locked, dirty, catalog, update }: Props) {
  const { api } = useDi().instances;
  const [selected, setGroup] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const plugin = catalog.plugins.find(p => p.id === selected) ?? catalog.plugins[0];
  const disabled = locked || busy;

  async function configure(input: Record<string,unknown>) {
    setBusy(true);
    setMessage('');
    try {
      const result = await api.get('/plugins', undefined, input);
      if (input.op === 'probe') { setMessage(executionMessage(result)); return; }
      const next = result as Catalog;
      update(next);
      const added = next.plugins.find(p => !catalog.plugins.some(old => old.id === p.id));
      if (added) { setGroup(added.id); setMessage(t('Plugin added.')); }
      if (input.op === 'remove') setGroup('');
      if (input.op === 'settings') { setRevision(r => r+1); setMessage(t('Settings saved.')); }
    } catch {
      setMessage(input.op === 'install' ? t('Check the plugin files, permissions, duplicate IDs and shortcuts.')
        : input.op === 'remove' ? t('Reassign buttons using this plugin and save all changes first.') : t('Check your plugin settings.'));
    } finally { setBusy(false); }
  }

  return <div className="plugin-editor">
    <div className="plugin-heading">
      <h2><label htmlFor="plugin-list">{t('Plugins')}</label></h2>
      <button disabled={disabled} aria-label={t('Add plugin')} onClick={() => void configure({op:'install'})}>{t('＋ Add')}</button>
      {plugin && <button disabled={disabled || dirty} aria-label={t('Remove {0} plugin',plugin.name)}
        title={dirty ? t('Save or discard button changes first.') : t('Remove {0}',plugin.name)}
        onClick={() => {
          if (confirm(t('Remove the {0} plugin?',plugin.name))) void configure({op:'remove',id:plugin.id});
        }}>{t('Remove')}</button>}
    </div>
    <select id="plugin-list" value={plugin?.id ?? ''} disabled={disabled || !plugin} onChange={e => {
      setGroup(e.target.value); setMessage('');
    }}>
      {!plugin && <option value="">{t('No plugins installed')}</option>}
      {catalog.plugins.map(p => <option key={p.id} value={p.id}>{pluginText(p,p.name)}</option>)}
    </select>
    {!plugin && !busy && <p>{t('Select ＋ Add and choose manifest.json or a shortcut JSON file.')}</p>}
    {plugin && <>
      {!!plugin.actions.length && <p><strong>{t('Edit buttons')} → {t('Plugins')}</strong><br/>
        {plugin.actions.map(a => pluginText(plugin,a.label)).join(' · ')}</p>}
      {!!plugin.idle?.length && <p><strong>{t('Display settings')} → {t('Show')}</strong><br/>
        {plugin.idle.map(v => pluginText(plugin,v.label)).join(' · ')}</p>}
      {plugin.description?.en && <p style={{whiteSpace:'pre-line',overflowWrap:'anywhere'}}>{pluginDescription(plugin.description)}</p>}
      {(plugin.fields?.length || plugin.probe) ? <PluginSettings key={plugin.id+':'+revision} plugin={plugin}
        saved={catalog.settings[plugin.id]} disabled={disabled} configure={configure}/> : null}
      {plugin.actions.some(a => a.key || a.shortcut) && <>
        {!plugin.description?.en && <p>{t('Register these global shortcuts in the target app.')}</p>}
        {plugin.actions.filter(a => (a.key || a.shortcut)).map(a =>
          <p key={a.id}>{pluginText(plugin,a.label)}<br/><kbd>{shortcutLabel(a.shortcut ?? 'Ctrl+Alt+Shift+'+a.key)}</kbd></p>)}
        <p>{t('On Mac, use Option for Alt. Avoid shortcuts used by other apps.')}</p>
      </>}
    </>}
    <p role="status">{message}</p>
  </div>;
}

export function PluginActions({ plugins, value, locked, select, manage }: {
  plugins: Plugin[]; value?: string; locked: boolean; manage: () => void;
  select: (plugin: string, file: string) => void;
}) {
  const [selected, setGroup] = useState(value?.split('.')[0] ?? '');
  const available = plugins.filter(p => p.actions.length);
  const plugin = available.find(p => p.id === selected) ?? available[0];
  const current = value ? lookup(available, value) : null;
  if (!plugin) return <button onClick={manage}>{t('Manage plugins')}</button>;
  return <>
    <label>{t('Plugins')}<select disabled={locked} value={plugin.id} onChange={e => setGroup(e.target.value)}>
      {available.map(p => <option key={p.id} value={p.id}>{pluginText(p,p.name)}</option>)}
    </select></label>
    <label>{t('Action')}<select disabled={locked} value={current?.plugin.id === plugin.id ? value : ''}
      onChange={e => {
        const entry = lookup(available, e.target.value);
        if (entry) select(e.target.value, entry.file);
      }}>
      <option value="" disabled>{t('Choose an action')}</option>
      {plugin.actions.map(a => <option key={a.id} value={plugin.id+'.'+a.id}>{pluginText(plugin,a.label)}</option>)}
    </select></label>
    {current && current.plugin.id !== plugin.id && <p>{t('Current action ({0}) stays active until you choose another action.',current.file)}</p>}
  </>;
}
