// A bench frame begins once the files asked before it landed: a read is counted in flight from its
// start to its end, on a counter a worker thread shares with the thread that started it; the wait
// before a frame lasts until a round began no read, and refuses by name a read still in flight
// past its bound.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { countedRead, filesReading, readsBegun, readsInFlight } from './fileFetch.ts'
import { NodeWorker, type PortEvent } from './worker.ts'
import { settleAnswers } from './answers.ts'

const turn = () => new Promise<void>((done) => setImmediate(done))
const turns = async (count: number) => {
  for (let i = 0; i < count; i++) await turn()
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
  const dir = mkdtempSync(join(tmpdir(), 'answers-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // A worker that works `data` ms on each message before it answers, as a cell's decode does.
  const module = join(dir, 'busy.mjs')
  writeFileSync(
    module,
    'self.onmessage = ({ data }) => { const end = performance.now() + data; while (performance.now() < end); postMessage(data) }\n',
  )
  const worker = new NodeWorker(pathToFileURL(module))
  t.after(() => worker.terminate())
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

test('a worker thread counts its reads on the counter of the thread that started it', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'answers-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const data = join(dir, 'ten.bin')
  writeFileSync(data, Buffer.alloc(10))
  // A worker module as the engine's are: it reads the file it is told with its `fetch`.
  const module = join(dir, 'reader.mjs')
  writeFileSync(
    module,
    'self.onmessage = async ({ data }) => postMessage((await (await fetch(data)).arrayBuffer()).byteLength)\n',
  )
  const worker = new NodeWorker(pathToFileURL(module))
  t.after(() => worker.terminate())
  const answer = new Promise<unknown>((done) =>
    worker.addEventListener('message', (event) => done((event as PortEvent).data)),
  )
  const begun = readsBegun()
  worker.postMessage(pathToFileURL(data).href)
  assert.equal(await answer, 10)
  assert.equal(readsBegun(), begun + 1, 'the worker’s read, counted here')
  assert.equal(readsInFlight(), 0)
})
