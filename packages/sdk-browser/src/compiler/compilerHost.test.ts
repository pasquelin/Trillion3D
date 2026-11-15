import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { runCompilerHost, TRAPPED, type HostPort } from './compilerHost.ts'
import { memoryLimits } from './wasmLimits.ts'

/**
 * A module of two threads, WASI with threads as the compiler's: its main spawns a thread with 7,
 * waits until the thread stores 7 at address 0, then writes `main` to its output; the thread writes
 * `done` to its error stream, stores its argument and wakes the main. From this source, through
 * `wat2wasm --enable-threads`:
 *
 * (module
 *   (import "env" "memory" (memory 1 1 shared))
 *   (import "wasi_snapshot_preview1" "fd_write" (func $write (param i32 i32 i32 i32) (result i32)))
 *   (import "wasi" "thread-spawn" (func $spawn (param i32) (result i32)))
 *   (func $say (param $fd i32) (param $at i32) (param $length i32) (param $scratch i32)
 *     (i32.store (local.get $scratch) (local.get $at))
 *     (i32.store offset=4 (local.get $scratch) (local.get $length))
 *     (drop (call $write (local.get $fd) (local.get $scratch) (i32.const 1)
 *       (i32.add (local.get $scratch) (i32.const 8)))))
 *   (func (export "_start")
 *     (i32.store (i32.const 64) (i32.const 0x6e69616d))
 *     (i32.store8 (i32.const 68) (i32.const 10))
 *     (drop (call $spawn (i32.const 7)))
 *     (block $done (loop $wait
 *       (br_if $done (i32.eq (i32.atomic.load (i32.const 0)) (i32.const 7)))
 *       (drop (memory.atomic.wait32 (i32.const 0) (i32.const 0) (i64.const -1)))
 *       (br $wait)))
 *     (call $say (i32.const 1) (i32.const 64) (i32.const 5) (i32.const 16)))
 *   (func (export "wasi_thread_start") (param $tid i32) (param $arg i32)
 *     (i32.store (i32.const 96) (i32.const 0x656e6f64))
 *     (i32.store8 (i32.const 100) (i32.const 10))
 *     (call $say (i32.const 2) (i32.const 96) (i32.const 5) (i32.const 32))
 *     (i32.atomic.store (i32.const 0) (local.get $arg))
 *     (drop (memory.atomic.notify (i32.const 0) (i32.const 1)))))
 */
const TWO_THREADS = Buffer.from(
  'AGFzbQEAAAABHQVgBH9/f38Bf2ABfwF/YAR/f39/AGAAAGACf38AAkYDA2VudgZtZW1vcnkCAwEBFndhc2lfc25hcHNob3Rf' +
    'cHJldmlldzEIZmRfd3JpdGUAAAR3YXNpDHRocmVhZC1zcGF3bgABAwQDAgMEBx4CBl9zdGFydAADEXdhc2lfdGhyZWFkX3N0' +
    'YXJ0AAQKmAEDHgAgAyABNgIAIAMgAjYCBCAAIANBASADQQhqEAAaC0QAQcAAQe3CpfMGNgIAQcQAQQo6AABBBxABGgJAA0BB' +
    'AP4QAgBBB0YNAUEAQQBCf/4BAgAaDAALC0EBQcAAQQVBEBACCzIAQeAAQeTeuasGNgIAQeQAQQo6AABBAkHgAEEFQSAQAkEA' +
    'IAH+FwIAQQBBAf4AAgAaCw==',
  'base64',
)

/** The host's port in Node: each thread a worker of `nodeThread.fixture.ts`; each stream's text kept. */
function nodePort(text: { 1: string; 2: string }, started: number[]): HostPort {
  return {
    startThread(start, ended) {
      started.push(start.thread)
      const worker = new Worker(new URL('./nodeThread.fixture.ts', import.meta.url))
      worker.once('message', ended)
      worker.once('error', (error) => ended({ thread: start.thread, trap: String(error) }))
      worker.postMessage(start)
      return { terminate: () => void worker.terminate() }
    },
    output: (fd, written) => (text[fd] += written),
  }
}

test("a module's threads are served by the host: the spawn, both streams and the main's end", async () => {
  const bytes = TWO_THREADS.buffer.slice(
    TWO_THREADS.byteOffset,
    TWO_THREADS.byteOffset + TWO_THREADS.length,
  )
  const module = await WebAssembly.compile(bytes)
  const text = { 1: '', 2: '' }
  const started: number[] = []
  const inputs = [{ folder: '/cache', files: new Map([['kept.bin', new Uint8Array([9])]]) }]
  const host = runCompilerHost(
    { module, memory: memoryLimits(bytes), args: [], inputs, output: '/cache' },
    nodePort(text, started),
  )
  const end = await host.done
  assert.equal(end.trap, undefined)
  assert.equal(end.exit, 0)
  assert.deepEqual(text, { 1: 'main\n', 2: 'done\n' })
  assert.deepEqual(started, [0, 1])
  assert.deepEqual([...end.files], [['kept.bin', new Uint8Array([9])]])
  assert.equal(end.memoryBytes, 65536, 'the bytes its memory reached: its one page')
})

test('inputs that cannot be placed end the run before the module starts, saying why', async () => {
  const module = await WebAssembly.compile(
    TWO_THREADS.buffer.slice(TWO_THREADS.byteOffset, TWO_THREADS.byteOffset + TWO_THREADS.length),
  )
  const started: number[] = []
  for (const path of ['../cache/x', '/x', 'a/./b', 'a/']) {
    const inputs = [{ folder: '/input/', files: new Map([[path, new Uint8Array(1)]]) }]
    const host = runCompilerHost(
      { module, memory: { initial: 1, maximum: 1 }, args: [], inputs, output: '/cache' },
      nodePort({ 1: '', 2: '' }, started),
    )
    assert.equal((await host.done).refused, `${path} is not inside its folder`)
  }
  const clash = new Map([
    ['a', new Uint8Array(1)],
    ['a/b', new Uint8Array(1)],
  ])
  const host = runCompilerHost(
    {
      module,
      memory: { initial: 1, maximum: 1 },
      args: [],
      inputs: [{ folder: '/input/', files: clash }],
      output: '/cache',
    },
    nodePort({ 1: '', 2: '' }, started),
  )
  assert.equal((await host.done).refused, 'a/b: a is a file')
  assert.deepEqual(started, [])
})

/** The two threads' module, compiled. */
const twoThreads = () =>
  WebAssembly.compile(
    TWO_THREADS.buffer.slice(TWO_THREADS.byteOffset, TWO_THREADS.byteOffset + TWO_THREADS.length),
  )

test('the run ended, each thread it started is stopped once', async () => {
  const port = nodePort({ 1: '', 2: '' }, [])
  const stopped: number[] = []
  const counted: HostPort = {
    ...port,
    startThread(start, ended) {
      const worker = port.startThread(start, ended)
      return { terminate: () => (stopped.push(start.thread), worker.terminate()) }
    },
  }
  const memory = { initial: 1, maximum: 1 }
  const job = { module: await twoThreads(), memory, args: [], inputs: [], output: '/cache' }
  assert.equal((await runCompilerHost(job, counted).done).exit, 0)
  assert.deepEqual(stopped.sort(), [0, 1])
})

/** `WebAssembly.Memory` as a constructor that throws `thrown` and counts its asks, for `t`. */
function memoryThrowing(t: TestContext, thrown: unknown) {
  const made = Object.getOwnPropertyDescriptor(WebAssembly, 'Memory')!
  const asked: unknown[] = []
  Object.defineProperty(WebAssembly, 'Memory', {
    ...made,
    value: function refused(descriptor: unknown) {
      asked.push(descriptor)
      throw thrown
    },
  })
  t.after(() => Object.defineProperty(WebAssembly, 'Memory', made))
  return asked
}

test('a memory the browser refuses ends the run before any thread, its bytes said', async (t) => {
  memoryThrowing(t, new RangeError('any words'))
  const started: number[] = []
  const memory = { initial: 1, maximum: 2 }
  const job = { module: await twoThreads(), memory, args: [], inputs: [], output: '/cache' }
  const end = await runCompilerHost(job, nodePort({ 1: '', 2: '' }, started)).done
  assert.deepEqual([end.exit, end.memoryRefused, end.files.size], [TRAPPED, 2 * 65536, 0])
  assert.deepEqual(started, [], 'no thread started')
})

test("a maximum no store may ask is the engine's defect, never asked; another error its own", async (t) => {
  const asked = memoryThrowing(t, new TypeError('shared memories are off'))
  const module = await twoThreads()
  const job = { module, memory: { initial: 1, maximum: 65537 }, args: [], inputs: [], output: '/' }
  const port = nodePort({ 1: '', 2: '' }, [])
  assert.throws(() => runCompilerHost(job, port), { code: 'INTERNAL' })
  assert.equal(asked.length, 0, 'no memory asked')
  const sane = { ...job, memory: { initial: 1, maximum: 2 } }
  assert.throws(() => runCompilerHost(sane, port), TypeError)
})
