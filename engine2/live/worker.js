'use strict';
// engine2/live — run a live game in a worker thread, so a table with asynchronous I/O (a socket,
// a terminal, timers for pacing) can drive the synchronous engine.
//
// The engine never yields. When it needs the outside world — show an operation and wait out its
// pause, ask the human something, wait for the human's next move, look up a card — the worker
// posts a request to the main thread and blocks on Atomics.wait. The main thread does the
// (possibly slow, possibly asynchronous) work with the adapter, posts the answer on a
// MessagePort and wakes the worker, which reads it with receiveMessageOnPort.
//
// Events the human sends unasked (`session.send`) go straight onto a second port; the worker
// picks them up whenever it next has a moment to apply them.

const { Worker, isMainThread, parentPort, workerData, MessageChannel, receiveMessageOnPort } = require('worker_threads');

if (!isMainThread && workerData && workerData.engine2Live) {
  const { playLive } = require('./driver');
  const flag = new Int32Array(workerData.sab);
  const replies = workerData.replies, events = workerData.events;
  const call = (type, payload) => {
    Atomics.store(flag, 0, 0);
    parentPort.postMessage({ type, payload });
    Atomics.wait(flag, 0, 0);
    const m = receiveMessageOnPort(replies);
    if (!m) throw new Error('live worker: no reply to ' + type);
    if (m.message && m.message.error) throw new Error('adapter.' + type + ': ' + m.message.error);
    return m.message.value;
  };
  const port = {
    emit: op => call('emit', op),
    ask: p => call('ask', p),
    next: ctx => { const m = receiveMessageOnPort(events); return m ? m.message : call('next', ctx); },
    poll: () => { const out = []; let m; while ((m = receiveMessageOnPort(events))) out.push(m.message); return out; },
    lookup: name => call('lookup', name),
    unread: rows => parentPort.postMessage({ type: 'unread', payload: rows }),       // not waited for: kept by the main thread
  };
  try {
    const result = playLive(workerData.config, port);
    parentPort.postMessage({ type: 'done', payload: result });
  } catch (e) {
    parentPort.postMessage({ type: 'error', payload: { message: e.message, stack: e.stack, unread: e.unread || null } });
  }
}

/**
 * Start a live game in a worker. Returns a session:
 *   done     Promise of the result (see driver.js `playLive`)
 *   send(ev) an inward event the human did unasked (applied at the next moment the engine can)
 *   stop()   end the game now (terminates the worker; `done` rejects)
 *   unread() the game's not-read list so far (see driver.js `unreadRows`): there even when the game was stopped or failed
 *
 * @param {object} config  as for playLive (plain data only: no functions)
 * @param {object} adapter { emit(op), ask(prompt), next?(ctx), lookup?(name), attach?(send) } — may return promises.
 *                         Without `next`, the worker waits for `session.send(event)` whenever it needs the human.
 */
function runLive(config, adapter) {
  const sab = new SharedArrayBuffer(4), flag = new Int32Array(sab);
  const rc = new MessageChannel(), ec = new MessageChannel();
  const cfg = Object.assign({}, config); delete cfg.onTable;
  const w = new Worker(__filename, { workerData: { engine2Live: true, config: cfg, sab, replies: rc.port2, events: ec.port2 }, transferList: [rc.port2, ec.port2] });
  let pendingNext = null, finished = false, unread = [];
  const wake = msg => { rc.port1.postMessage(msg); Atomics.store(flag, 0, 1); Atomics.notify(flag, 0); };
  const reply = v => wake({ value: v === undefined ? null : v });
  const done = new Promise((resolve, reject) => {
    w.on('message', async m => {
      try {
        switch (m.type) {
          case 'emit': await adapter.emit(m.payload); reply(null); break;
          case 'ask': reply(adapter.ask ? await adapter.ask(m.payload) : null); break;
          case 'next': if (adapter.next) reply(await adapter.next(m.payload)); else pendingNext = reply; break;
          case 'lookup': reply(adapter.lookup ? await adapter.lookup(m.payload) : null); break;
          case 'unread': unread = m.payload || []; break;
          case 'done': finished = true; if (m.payload && m.payload.unread) unread = m.payload.unread; resolve(m.payload); w.terminate(); break;
          case 'error': finished = true; if (m.payload.unread) unread = m.payload.unread; reject(Object.assign(new Error(m.payload.message), { stack: m.payload.stack, unread })); w.terminate(); break;
          default: break;
        }
      } catch (e) { wake({ error: String((e && e.message) || e) }); }
    });
    w.on('error', e => { finished = true; if (e && typeof e === 'object' && !e.unread) e.unread = unread.slice(); reject(e); });
    w.on('exit', code => { if (!finished) reject(Object.assign(new Error('live game stopped (worker exit ' + code + ')'), { unread })); });
  });
  const session = {
    done,
    send(ev) { if (pendingNext) { const f = pendingNext; pendingNext = null; f(ev); } else ec.port1.postMessage(ev); },
    stop() { w.terminate(); },
    unread() { return unread.slice(); },
  };
  if (adapter.attach) adapter.attach(session.send);
  return session;
}

module.exports = { runLive };
