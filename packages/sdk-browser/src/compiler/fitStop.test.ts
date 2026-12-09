// A ragdoll's fit in a world runs under that world's compiler stop (`CompilerLife`): the module
// switched off while the compiler's WebAssembly is fetched refuses the fit (`MODULE_OFF`) and no
// host starts; switched off while the host runs, the host is told to stop and let go, and the fit
// is refused with the module's refusal, never told as a cancelled one. The module started again
// makes a new stop, the page's own signal still stops a fit, and a world disposed stops none: its
// scene names no world from then on. The page's run is the real one (`pageCompile.ts`), its fetch
// and its workers stood in for.
import { getEventListeners } from 'node:events'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { COMPILER_CANCEL_LINE } from '../../../sdk-core/src/runtime/compilerRun.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../session/host/families.ts'
import { compilerForFit } from './fitGate.ts'
import { compilerWorld } from './kit.fixture.ts'
import { turns } from '../../../../tests/kit/turns.ts'

/** A model's sources the fit is handed, the file to compile among them. */
const source = { files: new Map([['body.gltf', new Uint8Array(1)]]), main: 'body.gltf' }

/** The smallest module the page's run takes: one import, a shared memory of one page at most
 *  (`(import "env" "memory" (memory 1 1 shared))`), whose limits the host reads. */
const MODULE = Uint8Array.from([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x02, 0x10, 0x01, 0x03, 0x65, 0x6e, 0x76, 0x06,
  0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 0x02, 0x03, 0x01, 0x01,
])

/** A stand-in for the page's host worker: what it was sent, and whether it was let go. */
class HostWorker {
  static started: HostWorker[] = []
  posted: unknown[] = []
  terminated = false
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: unknown = null
  onmessageerror: unknown = null
  constructor() {
    HostWorker.started.push(this)
  }
  postMessage(message: unknown) {
    this.posted.push(message)
  }
  terminate() {
    this.terminated = true
  }
}

/** `name` of the global scope set to `value` while `t` runs. */
function held(t: TestContext, name: string, value: unknown) {
  const was = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  t.after(() => {
    if (was) Object.defineProperty(globalThis, name, was)
    else Reflect.deleteProperty(globalThis, name)
  })
}

/** A page the compiler can run in — cross-origin isolated, its workers stood in for —, whose
 *  fetch of the compiler's module answers `answer` once it is asked; a module address of its own,
 *  so the page's cache of compiled modules holds none for it. */
function runningPage(t: TestContext, answer: () => Promise<Response>) {
  HostWorker.started = []
  held(t, 'crossOriginIsolated', true)
  held(t, 'Worker', HostWorker)
  let asked = () => {}
  const fetched = new Promise<void>((resolve) => (asked = resolve))
  t.mock.method(globalThis, 'fetch', () => (asked(), answer()))
  const compilerModule = `https://compiler.test/${Math.random().toString(36).slice(2)}.wasm`
  return { fetched, job: { compilerModule } }
}

/** A node under the scene of a world of its own, its compiler on. */
function fitWorld() {
  const world = compilerWorld()
  const root = new Group()
  world.scene.add(root)
  return { ...world, root }
}

test("switched off while the compiler's module is fetched, a fit is refused and starts no host", async (t) => {
  const { modules, root } = fitWorld()
  let land = (_: Response) => {}
  const { fetched, job } = runningPage(t, () => new Promise((resolve) => (land = resolve)))
  const { fitRagdollInPage } = await compilerForFit(root)
  const fit = fitRagdollInPage(source, job, [])
  await fetched
  modules.set('compiler', false)
  await assert.rejects(fit, { code: 'MODULE_OFF', message: /^A ragdoll's fit asks the compiler/ })
  assert.equal(HostWorker.started.length, 0, 'no host started')
  land(new Response(null, { status: 404 }))
})

test('switched off while the host runs, the host is told to stop, let go, and the fit refused', async (t) => {
  const { modules, root } = fitWorld()
  const { job } = runningPage(t, async () => new Response(MODULE))
  const { fitRagdollInPage } = await compilerForFit(root)
  const fit = fitRagdollInPage(source, job, [])
  // The module fetched and compiled, the host starts: a few turns of the event loop.
  for (let turn = 0; !HostWorker.started.length && turn < 1000; turn++) await turns(1)
  const [host] = HostWorker.started
  assert.ok(host, 'the host started')
  modules.set('compiler', false)
  assert.deepEqual(
    host!.posted.at(-1),
    { type: 'input', line: COMPILER_CANCEL_LINE },
    'told to stop',
  )
  // The host stops as the cancel line asks: its end, no file kept.
  host!.onmessage?.({ data: { type: 'end', end: { exit: 1, files: new Map() } } })
  await assert.rejects(fit, { code: 'MODULE_OFF', message: /^A ragdoll's fit asks the compiler/ })
  assert.equal(host!.terminated, true, 'its worker let go')
})

/** A stand-in compiler whose fit tells whether its signal was aborted as it began, and answers
 *  once `release` is called or rejects as its signal aborts — or, `late`, ends only at `release`,
 *  cancelled then if its signal aborted meanwhile, as a host ends past its grace. */
function standInFit(t: TestContext, late = false) {
  const ends: (() => void)[] = []
  const fitRagdollInPage = (_: unknown, job: { signal?: AbortSignal }) =>
    new Promise((resolve, reject) => {
      const aborted = job.signal?.aborted ?? false
      const cancel = () => reject(new Error('cancelled'))
      if (late) return void ends.push(() => (job.signal?.aborted ? cancel() : resolve({ aborted })))
      job.signal?.addEventListener('abort', cancel, { once: true })
      ends.push(() => resolve({ aborted }))
    })
  t.mock.method(families.browserCompiler, 'load', async () => ({ fitRagdollInPage }) as never)
  return { release: () => ends.splice(0).forEach((end) => end()) }
}

test("started again, a fit runs under a new stop; the page's own signal still stops it", async (t) => {
  const { modules, root } = fitWorld()
  const { release } = standInFit(t)
  modules.set('compiler', false)
  modules.set('compiler', true)
  const { fitRagdollInPage } = await compilerForFit(root)
  const fit = fitRagdollInPage(source, {}, [])
  release()
  assert.deepEqual(await fit, { aborted: false }, 'not stopped by the stop of before')
  const own = new AbortController()
  own.abort()
  const stopped = fitRagdollInPage(source, { signal: own.signal }, [])
  release()
  assert.deepEqual(await stopped, { aborted: true }, "the page's signal reaches the run")
})

test("a fit ended lets go of the world's stop and of the page's signal", async (t) => {
  const { root, stop } = fitWorld()
  const { release } = standInFit(t)
  const { fitRagdollInPage } = await compilerForFit(root)
  const page = new AbortController()
  const heard = () =>
    [stop(), page.signal].map((signal) => getEventListeners(signal, 'abort').length)
  const before = heard()
  const fit = fitRagdollInPage(source, { signal: page.signal }, [])
  release()
  await fit
  assert.deepEqual(heard(), before, 'no listener of the fit left on either')
})

test('switched off while the run goes on, the fit is refused at once, the run ending after', async (t) => {
  const { modules, root } = fitWorld()
  const { release } = standInFit(t, true)
  const { fitRagdollInPage } = await compilerForFit(root)
  let ended: unknown = null
  void fitRagdollInPage(source, {}, []).catch((error: unknown) => (ended = error))
  modules.set('compiler', false)
  await turns(1)
  assert.equal(
    (ended as { code?: string } | null)?.code,
    'MODULE_OFF',
    'refused before its run ends',
  )
  release()
})

test('a fit the page stopped first keeps its own end, the module switched off meanwhile', async (t) => {
  const { modules, root } = fitWorld()
  const { release } = standInFit(t, true)
  const { fitRagdollInPage } = await compilerForFit(root)
  const page = new AbortController()
  const fit = fitRagdollInPage(source, { signal: page.signal }, [])
  page.abort()
  modules.set('compiler', false)
  release()
  await assert.rejects(fit, { message: 'cancelled' }, "the page's cancel, not the module's")
})

test('two fits the stop refuses are refused each by an error of its own', async (t) => {
  const { modules, root } = fitWorld()
  standInFit(t)
  const { fitRagdollInPage } = await compilerForFit(root)
  const fits = [fitRagdollInPage(source, {}, []), fitRagdollInPage(source, {}, [])]
  modules.set('compiler', false)
  const [first, second] = await Promise.all(fits.map((fit) => fit.catch((error: unknown) => error)))
  for (const error of [first, second])
    assert.equal((error as { code?: string }).code, 'MODULE_OFF', 'each refused by the module')
  assert.notEqual(first, second, 'no error object shared between two fits')
})

test('a world disposed while a fit runs stops it not: the fit ends as one of no world', async (t) => {
  const { root, dispose } = fitWorld()
  const { release } = standInFit(t)
  const { fitRagdollInPage } = await compilerForFit(root)
  const fit = fitRagdollInPage(source, {}, [])
  dispose()
  release()
  assert.deepEqual(await fit, { aborted: false })
})
