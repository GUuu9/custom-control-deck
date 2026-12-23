import { t } from '../../shared/language.ts';
import type { IpcApi } from '../apis/ipc.api.ts';
import { SerialConnectionError, type SerialPortLike } from './radio.ts';

export async function openWindowsPort(api: Pick<IpcApi, 'get'>): Promise<SerialPortLike | null> {
  const opened = await api.get('/open-serial').catch(() => {
    throw new SerialConnectionError(t("Windows serial failed to start. Check PowerShell permissions."));
  });
  if (typeof opened === 'string') throw new SerialConnectionError(opened);
  if (opened !== true) return null;

  let closed = false;
  let timer: ReturnType<typeof setTimeout>;
  let incoming: ReadableStreamDefaultController<Uint8Array>;
  let pending = Promise.resolve();
  const batch: number[] = [];

  // Serialize idle reads and writes. Each write also returns any waiting button events.
  function exchange(data: number[]) {
    clearTimeout(timer);
    pending = pending.then(async () => {
      if (closed) return;
      const bytes = await api.get('/exchange-serial', undefined, data);
      if (!Array.isArray(bytes)) throw Error('Invalid serial reply');
      if (!closed && bytes.length) incoming.enqueue(Uint8Array.from(bytes));
    }).catch(error => {
      if (!closed) incoming.error(error);
      close();
      throw error;
    });
    return pending;
  }

  function poll() {
    clearTimeout(timer);
    if (!closed) timer = setTimeout(() => void exchange([]).then(poll, () => {}), 25);
  }

  function close() {
    closed = true;
    clearTimeout(timer);
  }

  return {
    async open() {},
    async close() { close(); },
    readable: new ReadableStream<Uint8Array>({
      start(controller) { incoming = controller; poll(); },
      cancel: close,
    }),
    writable: new WritableStream<Uint8Array>({
      async write(frame) {
        if (closed) throw Error('Port closed');
        batch.push(...frame);
        // A verification packet follows icon, canvas and font fragments.
        if ((frame[3] === 7 || frame[3] === 10 || (frame[3] === 19 && frame[2] === 20)) && batch.length < 920) return;
        await exchange(batch.splice(0));
        poll();
      },
    }),
  };
}
