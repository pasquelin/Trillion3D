// The compiler's host worker returns, from its `onmessage`, the run a job starts, settled once its
// end is told: a bench worker answers its rest ask once that settled (`bench/kit/workerBoot.ts`),
// so no frame begins while a compilation the page waits on still runs. The run's main thread is a
// worker of its own, which an answer that waits on nothing never waits behind.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NodeWorker, settleWorkers, type PortEvent } from '../../../../bench/kit/worker.ts'
import type { HostIn, HostOut } from './compilerHostWorker.ts'

/** The longest the workers may owe their rest here, ms: past it, the wait ends by name. */
const REST_MS = 60_000

/** A module of nothing: its main thread finds no `_start`, traps at once, and ends the run. */
const EMPTY = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])

test('a rest asked right after a compilation waits for its end to be told (#1598)', async (t) => {
  const worker = new NodeWorker(new URL('./compilerHostWorker.ts', import.meta.url))
  t.after(() => worker.terminate())
  const heard: string[] = []
  worker.addEventListener('message', (event) =>
    heard.push(((event as PortEvent).data as HostOut).type),
  )
  const module = new WebAssembly.Module(EMPTY)
  const job = { module, memory: { initial: 1, maximum: 1 }, args: [], inputs: [], output: '/out' }
  const compile: HostIn = { type: 'compile', job }
  worker.postMessage(compile)
  await settleWorkers(REST_MS, true)
  assert.deepEqual(heard, ['end'])
})
