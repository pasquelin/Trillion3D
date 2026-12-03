// A wait inside a worker shows in the world's loading (#1624): a worker's reads wait at its own
// gates and are refused by its own violations, but a world's loading is read on the page. A worker
// tells the thread that started it each change of what its reads wait on, and each address its
// policy refused; that thread says the wait as its own (`network`) and refuses the address by name
// with no request. The worker's own listeners never see these reports; a worker gone waits on
// nothing more.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { startModuleWorker } from '../../session/host/besideModule.ts'
import { drawing } from '../../session/world/loading/state.fixture.ts'
import { waitingFor } from '../../session/world/loading/steps.ts'
import { link } from './connectivity.ts'
import { checked } from './checked.ts'
import { LINK_REPORT, reportTo, type LinkReport } from './linkReport.ts'
import { outcome, platform, server, violation } from './checked.fixture.ts'

/** A worker the page starts, as the platform makes it: an event target, its messages fired at it. */
class FakeWorker extends EventTarget {
  ended = false
  postMessage() {}
  terminate() {
    this.ended = true
  }
  /** A message the worker posts up. */
  says(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
}

/** A worker the page starts on `url`: of another origin than the page's (`https://site.test`), on a
 *  stand-in of its own, which takes the page's policy; else on its own address, under its own. */
function started(t: TestContext, url = 'https://site.test/pageWorker.js') {
  const scope = globalThis as unknown as { Worker?: unknown }
  const original = scope.Worker
  scope.Worker = FakeWorker
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { origin: 'https://site.test', href: 'https://site.test/', protocol: 'https:' },
  })
  t.after(() => {
    scope.Worker = original
    Reflect.deleteProperty(globalThis, 'location')
  })
  return startModuleWorker(url) as unknown as FakeWorker
}

test('a worker waiting on the network is what the world waits for, till it waits no more or is gone', (t) => {
  const worker = started(t)
  const own: unknown[] = []
  worker.addEventListener('message', (event) => own.push((event as MessageEvent).data))
  const { loading } = drawing()
  loading.granted()
  loading.noted('contents', 'Preparing the meshes', { completed: 0, total: 10 })
  assert.equal(loading.read().step, 'meshes')
  worker.says({ protocol: LINK_REPORT, waits: 'cdn.test' })
  assert.deepEqual(
    [loading.read().step, loading.read().words, link.waits()],
    ['network', waitingFor('cdn.test'), 'cdn.test'],
  )
  worker.says({ protocol: LINK_REPORT, waits: null })
  assert.equal(loading.read().step, 'meshes', 'the step under way again')
  worker.says({ protocol: LINK_REPORT, waits: 'cdn.test' })
  worker.terminate()
  assert.deepEqual([worker.ended, link.waits(), loading.read().step], [true, undefined, 'meshes'])
  worker.says({ protocol: 'page-task', id: 1 })
  assert.deepEqual(
    own,
    [{ protocol: 'page-task', id: 1 }],
    'its own messages alone reach its listeners',
  )
  loading.close()
})

test('an address a stand-in worker’s policy refused — the page’s own — is refused here by name, with no request', async (t) => {
  const worker = started(t, 'https://cdn.test/dist/pageWorker.js')
  const { sent, run } = server(t, [200], 0)
  worker.says({
    protocol: LINK_REPORT,
    refused: { blocked: 'https://cdn.test/dist/kernels.wasm', directive: 'connect-src' },
  })
  const read = outcome(checked('https://cdn.test/dist/kernels.wasm'))
  await run(10, () => read.done)
  assert.equal((read.error as { code: string }).code, 'RESOURCE_BLOCKED_BY_POLICY')
  assert.equal(sent.length, 0)
})

test('a worker on its own address holds its own policy: what it refused is no refusal of the page', async (t) => {
  const worker = started(t)
  const { run } = server(t, [200], 0)
  worker.says({
    protocol: LINK_REPORT,
    refused: { blocked: 'https://own.test/dist/kernels.wasm', directive: 'connect-src' },
  })
  const read = outcome(checked('https://own.test/dist/kernels.wasm'))
  await run(10, () => read.done)
  assert.equal(read.value?.ok, true)
})

test('a worker tells the thread that started it what its reads wait on, and what its policy refused', async (t) => {
  const posted: LinkReport[] = []
  reportTo((report) => posted.push(report))
  t.after(() => reportTo(undefined))
  const { state, back, fire } = platform(t)
  state.online = false
  const { run } = server(t, ['network', 200], 0)
  const read = outcome(checked('http://worker.test/kernels.wasm'))
  await run(5)
  assert.deepEqual(posted.at(-1), { protocol: LINK_REPORT, waits: 'worker.test' })
  back()
  await run(50, () => read.done)
  assert.deepEqual(posted.at(-1), { protocol: LINK_REPORT, waits: null })
  fire(violation('https://blocked.test/a.bin'))
  assert.deepEqual(posted.at(-1), {
    protocol: LINK_REPORT,
    refused: { blocked: 'https://blocked.test/a.bin', directive: 'connect-src' },
  })
})

test('an error thrown in a worker that runs on leaves its wait said; a worker that failed to load waits on nothing', (t) => {
  const worker = started(t)
  worker.says({ protocol: LINK_REPORT, waits: 'cdn.test' })
  // An uncaught error inside it: an `ErrorEvent`, its message said; the worker runs on.
  worker.dispatchEvent(Object.assign(new Event('error'), { message: 'Uncaught TypeError: x' }))
  assert.equal(link.waits(), 'cdn.test')
  // Its script never loaded: a bare `error`.
  worker.dispatchEvent(new Event('error'))
  assert.equal(link.waits(), undefined)
})

test('a worker that closes itself while it waits takes its wait back first', async (t) => {
  const posted: LinkReport[] = []
  reportTo((report) => posted.push(report))
  t.after(() => reportTo(undefined))
  let closed = 0
  const scope = globalThis as { close?: () => void }
  scope.close = () => void closed++
  t.after(() => delete scope.close)
  const { state } = platform(t)
  state.online = false
  const { run } = server(t, ['network'], 0)
  void checked('http://closing.test/kernels.wasm').catch(() => {})
  await run(5)
  assert.deepEqual(posted.at(-1), { protocol: LINK_REPORT, waits: 'closing.test' })
  scope.close!()
  assert.deepEqual([posted.at(-1), closed], [{ protocol: LINK_REPORT, waits: null }, 1])
})
