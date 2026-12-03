// A reader of the frame's time that draws a still view (`TimeOptions.drawStill`): while one is
// open, every session of its world draws each image its views would hold still, after the hold's
// own decision (`holdWebgpuFrame`, reason `forced`), timed; an image the hold draws keeps its
// reason; closed, the view is held again. With none, every frame decision is the hold's, as with
// no reader.
// On the red quad, prepared on a device that times its passes, at a fixed render scale, no channel
// listened: nothing but a reader samples, and the frame pace once a frame came late or the loop
// drew at every refresh for its sample time (`framePace.ts` `wantsCosts`). The frames' timestamps
// (`frameStart`) are the machine's clock where no display gives them — a loaded machine's frames
// come late —, a refresh apart where a test holds the display's timeline (`holdDisplay`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { renderWebgpuPages } from '../../frame/render/render.ts'
import { flushWebgpuPages } from '../../frame/render/flush.ts'
import { disposeTiming } from '../../frame/prepare/timing.ts'
import { BACKEND, type FakeDeviceOptions } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createTimeRecord, type TimeRecord } from './record.ts'
import { openTime } from './window.ts'
import { NEVER } from './gpu/cadence.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { HZ120 } from '../../frame/scale/scaleFit.fixture.ts'
import { SECOND_MS } from '../../frame/scale/scaleTargets.ts'

const TIMED: FakeDeviceOptions = { ...BACKEND, features: ['timestamp-query'] }

/** The quad on a session of the world keeping `time`, prepared, its first two images drawn: no
 *  channel listened, so no trace times its images. */
const quad = async (time: TimeRecord) =>
  (await drawnQuad({ time, renderScale: 1, onDiagnostic: undefined }, undefined, TIMED)).rt

/** The display's timeline the frames' timestamps are read on (`frameStart`) while a test holds it
 *  (`holdDisplay`): each frame begins a refresh after the last (`frames`), whatever the machine's
 *  load. None where no test holds one. */
let display: { currentTime: number } | undefined

/** The display's timeline held for the length of `t`, as a browser's document holds it, once the
 *  session is prepared: it makes its own canvas where there is a document (`preparePresenter`).
 *  It begins a second past the machine's time: the frames drawn as the session was prepared, on
 *  the machine's clock, are a pause before its first (`PAUSE_MS`) and past the refresh's window
 *  (`refreshClock.ts`), no interval of theirs measured beside the display's. On that timeline the
 *  pace wants no cost while the images drawn since it is held span less than its sample window
 *  (`SAMPLE_MS`, `framePaceWindow.ts`), hence the short period `HZ120`. */
function holdDisplay(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document'),
    timeline = { currentTime: performance.now() + SECOND_MS }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
  display = timeline
  t.after(() => {
    display = undefined
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  })
}

/** `count` frames of `rt`'s main view seen by `seen`, each drawn or held and flushed, a refresh of
 *  the display after the last where a test holds it (`holdDisplay`): their verdicts and why they
 *  were drawn (`FrameMetrics.frameVerdict`, `drawnBecause`). */
async function frames(rt: WebgpuPagesRuntime, count: number, seen = camera()) {
  const decided: [string, string | null][] = []
  for (let i = 0; i < count; i++) {
    if (display) display.currentTime += HZ120
    renderWebgpuPages(rt, seen)
    await flushWebgpuPages(rt)
    decided.push([rt.run.frameVerdict, rt.run.drawnBecause])
  }
  return decided
}

const FORCED: [string, string] = ['drawn', 'forced'],
  STILL: [string, null] = ['still', null],
  FINAL: [string, string] = ['noiseFinal', 'noisePhase']

/** The frames of `rt` seen by `seen` until one is decided as `until` (at most 400), their
 *  decisions (`frames`), the last `until`. */
async function framesUntil(
  rt: WebgpuPagesRuntime,
  until: [string, string | null],
  seen = camera(),
) {
  const decided: [string, string | null][] = []
  while (decided.length < 400 && String(decided.at(-1)) !== String(until))
    appendAll(decided, await frames(rt, 1, seen))
  assert.deepEqual(decided.at(-1), until, 'the view settled')
  return decided
}

/** The quad's session, its view held still (its temporal history whole, the noise's final image
 *  drawn), on the display's timeline held for the length of `t` where one is given
 *  (`holdDisplay`). */
async function stillQuad(time = createTimeRecord(), t?: TestContext) {
  const rt = await quad(time)
  if (t) holdDisplay(t)
  await framesUntil(rt, STILL)
  return rt
}

const sampled = (rt: WebgpuPagesRuntime) => rt.timing.gpuTiming!.stats().sampledFrames

/** The forcing let go, `rt`'s view settles by the hold's own rule, never forced, to the noise's
 *  final image drawn again at its canonical phase, and is held on it: the image a session never
 *  measured holds. */
async function settlesOnFinal(rt: WebgpuPagesRuntime, seen = camera()) {
  const settling = await framesUntil(rt, STILL, seen)
  assert.ok(
    settling.every(([, because]) => because !== 'forced'),
    'nothing forced once closed',
  )
  // `noiseFinal`: drawn on its anchor, the noise's index 0 (`isFinalImage`).
  assert.deepEqual(settling.at(-2), FINAL, 'the final image drawn again, its noise canonical')
  assert.deepEqual(await frames(rt, 2, seen), [STILL, STILL])
}

test('a reader that draws a still view draws each image the view would hold, timed; closed, held again from the next frame', async (t) => {
  // On the display's timeline no frame comes late, whatever the machine's load, and the frame
  // pace wants no cost: nothing but the reader samples.
  const rt = await stillQuad(createTimeRecord(), t),
    time = rt.context.time!
  assert.deepEqual(await frames(rt, 2), [STILL, STILL])
  const reader = openTime(time, { drawStill: true }),
    before = sampled(rt)
  assert.deepEqual(await frames(rt, 3), [FORCED, FORCED, FORCED])
  assert.equal(sampled(rt) - before, 3, 'each image sampled for the reader')
  reader.close()
  const held = sampled(rt)
  await settlesOnFinal(rt)
  assert.equal(sampled(rt), held, 'closed, nothing sampled')
  assert.equal(rt.timing.forced.every, NEVER)
})

test('a reader that draws a still view closed as the machine lags: nothing sampled', async (t) => {
  // The machine's clock (`performance.now`), which times the frames where no display does: still
  // as the session is prepared, then the display's time and what the machine ran late by.
  const at = performance.now()
  let late = 0
  t.mock.method(performance, 'now', () => (display?.currentTime ?? at) + late)
  const rt = await stillQuad(createTimeRecord(), t),
    reader = openTime(rt.context.time!, { drawStill: true })
  assert.deepEqual(await frames(rt, 3), [FORCED, FORCED, FORCED])
  reader.close()
  const held = sampled(rt)
  // The frame after it closed begins three refreshes late on the machine's clock, a late frame of
  // the pace's were its timestamps the machine's: on the display's, it is on time.
  late = 3 * HZ120
  await settlesOnFinal(rt)
  assert.equal(sampled(rt), held, 'closed, nothing sampled')
})

test('a reader that draws a still view forces only what the hold would hold: a moved camera draws for `view`, kept, then the view settles to forced images', async () => {
  const rt = await stillQuad(),
    reader = openTime(rt.context.time!, { drawStill: true }),
    moved = camera()
  moved.position.x += 0.1
  moved.updateMatrixWorld()
  const [first, ...settling] = await framesUntil(rt, FORCED, moved)
  assert.deepEqual(first, ['drawn', 'view'])
  // Kept, the moved image arms the hold at the new pose: it draws for `view` no more, the view
  // settles by the hold's own reasons, and is forced again.
  assert.ok(settling.length > 1 && settling.every(([, because]) => because !== 'view'))
  reader.close()
  await settlesOnFinal(rt, moved)
})

test('a reader that draws a still view leaves targets made aside to the hold: swapped in at the frame they are with no reader', async () => {
  const [plain, still] = [await stillQuad(), await stillQuad()]
  const reader = openTime(still.context.time!, { drawStill: true })
  const decide = async (rt: WebgpuPagesRuntime) => {
    // A render-scale change at the display's size: the targets are made aside (`asksAside`).
    rt.views.main.scale.set({ min: 0.5, max: 0.75 })
    const sizes: number[] = []
    for (let i = 0; i < 4; i++) sizes.push((await frames(rt, 1), rt.gpu.allocatedSize[0]))
    return sizes
  }
  const [alone, forced] = [await decide(plain), await decide(still)]
  assert.ok(alone.at(-1)! < alone[0], `swapped in with no reader: ${alone}`)
  assert.deepEqual(forced, alone, 'swapped in at the same frame')
  assert.equal(still.gpu.targetGrant, undefined, 'no set left aside')
  reader.close()
})

test('two readers, one drawing a still view: the plain one closed, the images are still forced; the other closed, held', async () => {
  const rt = await stillQuad(),
    time = rt.context.time!
  const plain = openTime(time),
    still = openTime(time, { drawStill: true })
  assert.deepEqual(await frames(rt, 2), [FORCED, FORCED])
  plain.close()
  assert.deepEqual(await frames(rt, 2), [FORCED, FORCED], 'the reader that asked still open')
  still.close()
  await settlesOnFinal(rt)
})

test('with no reader that draws a still view, every frame decision is the one made with no reader', async () => {
  // The oracle: the same session with no reader at all, frame for frame, from its first images
  // to its view held still.
  const read = createTimeRecord(),
    reader = openTime(read, { every: 1 })
  const [timed, alone] = [await quad(read), await quad(createTimeRecord())]
  const [decided, oracle] = [await frames(timed, 160), await frames(alone, 160)]
  assert.deepEqual(decided, oracle)
  assert.deepEqual(oracle.at(-1), STILL, 'the sequence reaches the held view')
  // Its every image, past the few the pace samples where frames came late.
  assert.ok(sampled(timed) > sampled(alone), 'the reader timed its images')
  assert.equal(timed.timing.forced.every, NEVER)
  reader.close()
})

test('a reader that draws a still view forces every session of its world, one opened after it too; a session closed follows it no more', async () => {
  const time = createTimeRecord(),
    first = await stillQuad(time)
  const reader = openTime(time, { drawStill: true })
  const second = await quad(time)
  assert.deepEqual(await frames(first, 1), [FORCED])
  // Opened while it is open: settling by the hold's reasons, then forced.
  await framesUntil(second, FORCED)
  disposeTiming(second)
  reader.close()
  assert.equal(first.timing.forced.every, NEVER)
  assert.equal(second.timing.forced.every, 1, 'the closed session heard nothing more')
})
