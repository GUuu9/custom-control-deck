import { t } from '../../shared/language.ts';
import { keys, names, type Metric, type Status } from '../../shared/status.ts';

export function StatusEditor({ status, change }: { status: Status; change: (next: Status) => void }) {
  const { items } = status;
  function move(from: number, to: number) {
    if (from < 0 || from === to || to < 0 || to >= items.length) return;
    const next = items.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    change({ ...status, items: next });
  }
  function options(current?: Metric) {
    return keys.filter(key => key === current || !items.includes(key))
      .map(key => <option key={key} value={key}>{t(names[key])}</option>);
  }
  return <fieldset className="status-editor">
    <legend>{t("PC status")}</legend>
    <div className="controls">
      <label>{t("Header")}<select value={status.header} onChange={e => change({ ...status, header: Number(e.target.value) })}>
        {['24-hour clock','12-hour clock','Month, day & weekday','Hidden'].map((name, i) =>
          <option key={name} value={i} disabled={i === 3 && !items.length}>{t(name)}</option>)}
      </select></label>
      <label>{t("Refresh interval")}<select value={status.interval} onChange={e => change({ ...status, interval: Number(e.target.value) })}>
        {[1,2,5].map(n => <option key={n} value={n}>{t("{0}s", n)}</option>)}
      </select></label>
    </div>
    {items.map((key, i) => <div className="controls" key={key} draggable
      onDragStart={e => e.dataTransfer.setData('application/x-custom-control-deck-metric', key)}
      onDragOver={e => e.preventDefault()} onDrop={e => {
        e.preventDefault();
        move(items.indexOf(e.dataTransfer.getData('application/x-custom-control-deck-metric') as Metric), i);
      }}>
      <select aria-label={t('Item {0}', i+1)} value={key} onChange={e =>
        change({ ...status, items: items.with(i, e.target.value as Metric) })}>{options(key)}</select>
      <button aria-label={t('Move {0} up', t(names[key]))} disabled={!i} onClick={() => move(i,i-1)}>↑</button>
      <button aria-label={t('Move {0} down', t(names[key]))} disabled={i === items.length-1} onClick={() => move(i,i+1)}>↓</button>
      <button aria-label={t('Remove {0}', t(names[key]))} disabled={items.length === 1 && status.header === 3}
        onClick={() => change({ ...status, items: items.filter(item => item !== key) })}>{t("Remove")}</button>
    </div>)}
    {items.length < 3 && <select aria-label={t("Add item")} value="" onChange={e =>
      change({ ...status, items: [...items, e.target.value as Metric] })}>
      <option disabled value="">{t("＋ Add item")}</option>{options()}
    </select>}
    <div className="controls">
      <label className="automatic"><input type="checkbox" checked={status.gauge} disabled={!status.value}
        onChange={e => change({ ...status, gauge: e.target.checked })}/>{t("Gauge")}</label>
      <label className="automatic"><input type="checkbox" checked={status.value} disabled={!status.gauge}
        onChange={e => change({ ...status, value: e.target.checked })}/>{t("Value")}</label>
    </div>
    <small>{t("Pending or unsupported readings appear as --.")}</small>
    {items.some(key => key === 'up' || key === 'down') && <small>{t("K = KB/s, M = MB/s · Gauge limit 100 MB/s")}</small>}
  </fieldset>;
}
