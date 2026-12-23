// A bench frame begins once the files asked before it landed: a read is counted in flight from its
// start to its end, on a counter a worker thread shares with the thread that started it; the wait
// before a frame lasts until a round began no read — a digest the page asks among them —, and
// refuses by name a read still in flight past its bound. Its workers are at rest once each says so,
// answering an ask behind the messages posted to it: one held without spending any time — as a
// thread this machine does not serve — is not.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { countDigests } from './digests.ts'
import { countedRead, filesReading, readsBegun, readsInFlight } from './fileFetch.ts'
import { NodeWorker, type PortEvent } from './worker.ts'
import { settleAnswers } from './answers.ts'
import { turns } from '../../tests/kit/turns.ts'

/** A worker on a module of `source`, written in a folder of its own; both gone after `t`. */
function startWorker(t: TestContext, source: string) {
  const dir = mkdtempSync(join(tmpdir(), 'answers-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const module = join(dir, 'worker.mjs')
  writeFileSync(module, source)
  const worker = new NodeWorker(pathToFileURL(module))
  t.after(() => worker.terminate())
  return { worker, dir }
}

/** A worker that answers each message with its data. */
const ECHO = 'self.onmessage = ({ data }) => postMessage(data)\n'

/** The bound a held worker is refused at, ms: held, it never answers, whatever the bound. */
const HELD_MS = 100

/** Modules held on the broadcast channel named `quoted`, idle in their loop, spending no time:
 *  each says `held` there once it waits, and goes on at the first word back. One holds while its
 *  module loads, the message posted to it waiting; one in the promise its handler returned. */
const LOADING = (quoted: string) => `const channel = new BroadcastChannel(${quoted})
channel.postMessage('held')
await new Promise((done) => (channel.onmessage = done))
${ECHO}`
const HANDLING = (quoted: string) => `const channel = new BroadcastChannel(${quoted})
const go = new Promise((done) => (channel.onmessage = done))
self.onmessage = async ({ data }) => {
  channel.postMessage('held')
  await go
  postMessage(data)
}
`

/** The worker of `source` on the channel `name`, asked one message, once held: the order its
 *  answer lands in, and its release. */
async function heldWorker(t: TestContext, name: string, source: (quoted: string) => string) {
  const channel = new BroadcastChannel(name)
  t.after(() => channel.close())
  const held = new Promise((done) => (channel.onmessage = done))
  const { worker } = startWorker(t, source(JSON.stringify(name)))
  const order: string[] = []
  worker.addEventListener('message', () => order.push('answer'))
  worker.postMessage('asked')
  await held
  return { order, release: () => channel.postMessage('go') }
}

/** Held, the worker owes its answer: a deterministic play's frame refuses by name rather than
 *  begin without it; let go, the frame begins once its answer landed. */
async function owesUntilLetGo({ order, release }: Awaited<ReturnType<typeof heldWorker>>) {
  await assert.rejects(settleAnswers(HELD_MS, true), { message: /^BENCH_WORKERS: / })
  assert.deepEqual<string[]>(order, [], 'no answer while held')
  const frame = settleAnswers(undefined, true).then(() => order.push('frame'))
  release()
  await frame
  assert.deepEqual(order, ['answer', 'frame'], 'the answer landed before the frame')
}

test('a file read is in flight from its start to its end, landed or failed, and named meanwhile', async () => {
  const begun = readsBegun()
  let land!: () => void, fail!: (error: Error) => void
  const landing = countedRead('file:///a.bin', () => new Promise<void>((done) => (land = done)))
  const failing = countedRead('file:///b.bin', () => new Promise<void>((_, no) => (fail = no)))
  assert.equal(readsInFlight(), 2)
  assert.equal(readsBegun(), begun + 2)
  assert.deepEqual(filesReading().sort(), ['file:///a.bin', 'file:///b.bin'])
  land()
  await landing
  fail(new Error('gone'))
  await assert.rejects(failing, { message: 'gone' })
  assert.equal(readsInFlight(), 0)
  assert.deepEqual(filesReading(), [])
})

test('a frame begins once the reads asked before it landed, and those their landing asked', async () => {
  const order: string[] = []
  const read = (href: string, ms: number) =>
    countedRead(href, async () => {
      if (ms) await sleep(ms)
      order.push(href)
    })
  // No read in flight when the wait begins: a read asked two turns on lands at once, and its
  // landing asks one more three turns later — past the wait's first round of turns.
  const chain = turns(2)
    .then(() => read('b', 0))
    .then(() => turns(3))
    .then(() => read('c', 5))
  await settleAnswers()
  order.push('frame')
  await chain
  assert.deepEqual(order, ['b', 'c', 'frame'])
  assert.equal(readsInFlight(), 0)
})

test('a read still in flight past the bound refuses the frame by name', async () => {
  let land!: () => void
  const stuck = countedRead('file:///stuck.bin', () => new Promise<void>((done) => (land = done)))
  await assert.rejects(settleAnswers(20), {
    message: /^BENCH_READS: .* 1 reads in flight \(file:\/\/\/stuck\.bin\)$/,
  })
  land()
  await stuck
  assert.equal(readsInFlight(), 0)
})

test("a deterministic play's frame waits for a worker busy past 50 ms, and ends by name on one busy past its bound (#1598)", async (t) => {
  // A worker that works `data` ms on each message before it answers, as a cell's decode does.
  const { worker } = startWorker(
    t,
    'self.onmessage = ({ data }) => { const end = performance.now() + data; while (performance.now() < end); postMessage(data) }\n',
  )
  let heard = 0
  worker.addEventListener('message', () => heard++)
  worker.postMessage(0) // the thread is up, its module loaded
  while (!heard) await sleep(5)
  worker.postMessage(120)
  await settleAnswers(5_000, true)
  assert.equal(heard, 2, 'the answer landed before the frame')
  worker.postMessage(400)
  await assert.rejects(settleAnswers(150, true), { message: /^BENCH_WORKERS: / })
  while (heard < 3) await sleep(5)
})

test('a worker held loading its module, no time spent, owes its answer (#1598)', async (t) => {
  await owesUntilLetGo(await heldWorker(t, 'answers-loading', LOADING))
})

test("a worker held in its handler's promise owes its answer as long (#1598)", async (t) => {
  await owesUntilLetGo(await heldWorker(t, 'answers-handling', HANDLING))
})

test('a worker that owes nothing is at rest, never refused at the bound (#1598)', async (t) => {
  const { worker } = startWorker(t, ECHO)
  const answered = new Promise((done) => worker.addEventListener('message', done))
  worker.postMessage('asked')
  await answered
  await settleAnswers(5_000, true)
})

test('a frame waits for what the page asks a worker on its answer (#1598)', async (t) => {
  const { worker } = startWorker(t, ECHO)
  const heard: unknown[] = []
  worker.addEventListener('message', (event) => {
    heard.push((event as PortEvent).data)
    if (heard.length === 1) worker.postMessage(2)
  })
  worker.postMessage(1)
  await settleAnswers(undefined, true)
  assert.deepEqual(heard, [1, 2])
})

test('a worker thread counts its reads on the counter of the thread that started it', async (t) => {
  // A worker module as the engine's are: it reads the file it is told with its `fetch`.
  const { worker, dir } = startWorker(
    t,
    'self.onmessage = async ({ data }) => postMessage((await (await fetch(data)).arrayBuffer()).byteLength)\n',
  )
  const data = join(dir, 'ten.bin')
  writeFileSync(data, Buffer.alloc(10))
  const answer = new Promise<unknown>((done) =>
    worker.addEventListener('message', (event) => done((event as PortEvent).data)),
  )
  const begun = readsBegun()
  worker.postMessage(pathToFileURL(data).href)
  assert.equal(await answer, 10)
  assert.equal(readsBegun(), begun + 1, 'the worker’s read, counted here')
  assert.equal(readsInFlight(), 0)
})

test('a digest the page asks is waited for as a read is, given back as the platform made it, counted once', async () => {
  let land!: () => void
  const made = new ArrayBuffer(32)
  const subtle = {
    digest: async (algorithm: string) => {
      await new Promise<void>((done) => (land = done))
      if (algorithm === 'none') throw new Error('no such digest')
      return made
    },
  } as unknown as SubtleCrypto
  countDigests(subtle)
  countDigests(subtle)
  const begun = readsBegun()
  const digest = subtle.digest('SHA-256', new Uint8Array(4))
  assert.deepEqual([readsBegun() - begun, readsInFlight()], [1, 1])
  let settled = false
  const wait = settleAnswers().then(() => (settled = true))
  await sleep(20)
  assert.equal(settled, false, 'a digest under way')
  land()
  assert.equal(await digest, made)
  await wait
  const refused = subtle.digest('none', new Uint8Array(4))
  land()
  await assert.rejects(refused, /no such digest/)
  assert.equal(readsInFlight(), 0)
})
