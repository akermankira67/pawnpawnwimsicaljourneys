// Воркер своего движка бота: собирается в dist/bot.js. Сообщение { id, input } → { id, type:'done', result } | { id, type:'error', message }.
import { createJob } from './bot.js'

function run({ id, input }, post) {
  try {
    const job = createJob(input)
    while (!job.step(Infinity));
    post({ id, type: 'done', result: job.result, depth: job.depth, nodes: job.nodes })
  } catch (e) {
    post({ id, type: 'error', message: String(e?.message ?? e) })
  }
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
  self.onmessage = e => run(e.data, m => self.postMessage(m))
} else {
  // Node: тот же код в worker_threads.
  const port = globalThis.process?.getBuiltinModule?.('worker_threads')?.parentPort
  if (port) port.on('message', d => run(d, m => port.postMessage(m)))
}
