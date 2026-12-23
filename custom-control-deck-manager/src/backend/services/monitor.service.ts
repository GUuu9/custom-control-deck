import { cpus, freemem, totalmem } from 'node:os';

import { keys } from '../../shared/status.ts';
import { sensors } from './sensors.ts';

function sample() {
  let idle = 0, total = 0;
  for (const { times } of cpus()) {
    idle += times.idle;
    for (const ticks of Object.values(times)) total += ticks;
  }
  return { idle, total };
}
export class MonitorService {
  private previous = sample();
  private pending = false;
  private latest?: Awaited<ReturnType<typeof sensors>>;
  private lastRead = -Infinity;
  private selection = '';
  read(input: unknown = []) {
    if (!Array.isArray(input) || input.length > keys.length ||
        !input.every(key => keys.includes(key))) throw Error('Invalid metrics');
    const items = keys.filter(key => key !== 'cpu' && key !== 'ram' && input.includes(key));
    const now = performance.now();
    if (!items.length) {
      this.latest = undefined;
      this.selection = '';
    } else if (!this.pending && (this.selection !== items.join() || now-this.lastRead >= 900)) {
      this.pending = true;
      this.lastRead = now;
      this.selection = items.join();
      void sensors(items, this.latest?.totals).then(result => {
        if (this.selection === items.join()) this.latest = result;
      }).finally(() => { this.pending = false; });
    }
    const previous = this.previous;
    const next = this.previous = sample();
    const elapsed = next.total - previous.total;
    const cpu = elapsed > 0 ? Math.round(100 * (1 - (next.idle - previous.idle) / elapsed)) : 0;
    return { ...this.latest?.data, cpu: Math.min(100, Math.max(0, cpu)), ram: Math.round(100 * (1 - freemem() / totalmem())) };
  }
}
