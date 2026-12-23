// OBS WebSocket v5. The password stays local.
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

let socket;
let ready;
const pending = new Map();
function connect({ settings, setButton }) {
  if (ready) return ready;
  const ws = new WebSocket('ws://127.0.0.1:' + settings.port);
  socket = ws;
  ready = new Promise(resolve => {
    let phase = 0;
    const timer = setTimeout(() => close('timeout'), 8000);
    function close(status) {
      if (socket !== ws) return;
      clearTimeout(timer);
      socket = ready = undefined;
      resolve(status);
      for (const request of pending.values()) request.finish(status);
      setButton('StartRecord', {});
      setButton('ToggleRecordPause', {});
      ws.close();
    }
    function update(active, paused) {
      setButton('StartRecord', active ? { color:'#ff5252' } : {});
      setButton('ToggleRecordPause', active ? {
        icon: paused ? 'ResumeRecord' : 'PauseRecord',
        color: paused ? '#ffc048' : '#ff5252',
      } : {});
    }
    ws.onclose = event => close(event.code === 4009 ? 'auth' : 'offline');
    ws.onmessage = async event => {
      if (socket !== ws) return;
      try {
        if (typeof event.data !== 'string' || event.data.length > 65536) return close('failed');
        const {op,d} = JSON.parse(event.data);
        if (op === 0 && phase === 0) {
          phase = 1;
          let authentication;
          if (d.authentication) {
            if (!settings.password) return close('auth');
            const {salt,challenge} = d.authentication;
            if (typeof salt !== 'string' || typeof challenge !== 'string') return close('failed');
            authentication = await digest(await digest(settings.password + salt) + challenge);
          }
          ws.send(JSON.stringify({op:1,d:{rpcVersion:1,eventSubscriptions:64,authentication}}));
        } else if (op === 2 && phase === 1) {
          clearTimeout(timer);
          phase = 2;
          resolve('connected');
          void request('GetRecordStatus');
        } else if (op === 5 && phase === 2 && d.eventType === 'RecordStateChanged') {
          update(d.eventData.outputActive,d.eventData.outputState === 'OBS_WEBSOCKET_OUTPUT_PAUSED');
        } else if (op === 7 && phase === 2) {
          const item = pending.get(d.requestId);
          if (!item || item.type !== d.requestType) return;
          if (d.requestStatus.result && item.type === 'GetRecordStatus') {
            update(d.responseData.outputActive,d.responseData.outputPaused);
          }
          item.finish(d.requestStatus.result ? 'done' : 'failed');
        }
      } catch { close('failed'); }
    };
  });
  return ready;
}

function request(type) {
  return new Promise(resolve => {
    const requestId = crypto.randomUUID();
    const timer = setTimeout(() => finish('timeout'), 3000);
    function finish(result) {
      clearTimeout(timer);
      pending.delete(requestId);
      resolve(result);
    }
    pending.set(requestId,{type,finish});
    try { socket.send(JSON.stringify({op:6,d:{requestId,requestType:type}})); }
    catch { finish('offline'); }
  });
}

export function onStart(context) { void connect(context); }
export async function onTest(context) {
  const status = await connect(context);
  if (status !== 'connected') return status;
  const result = await request('GetVersion');
  return result === 'done' ? 'connected' : result;
}
export async function onPress(context) {
  const status = await connect(context);
  return status === 'connected' ? request(context.action) : status;
}
