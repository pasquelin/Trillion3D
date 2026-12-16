// A still view reads whether the sky light's capture owes it frames at every image
// (`skyCaptureOwed`, `everyImage.ts`): whether a program started after the first image still
// compiles walks only those still compiling — one landed or refused leaves the list, a landing told
// once (`landed`), which the capture makes its own state — and makes nothing, so a view at rest walks
// no pipeline and allocates nothing. The passes told of a landing instead (`settled`: the clouds, the
// reflections) are told once all they started settled, by the compiles themselves, no image reading.
// Every program started after the first image is in the ledger as swapped in: a page's read — a
// flush's barrier — waits for it, no frame does.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  collectUntil,
  leastHeapGrowth,
} from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { landUntil } from '../../../lighting/deferred/swapIn.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
} from '../../../lighting/deferred/compileLedger.ts'
import type { PreparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { askedPipelines } from '../../../lighting/deferred/askedPipelines.ts'
import { createSkyLightCapture } from './capture.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

/** A program started after the first image, compiling until `landed` or `refused` says, that
 *  counts the looks at it. */
function program(device: GPUDevice) {
  const state = { compiling: true, refused: false, reads: 0 }
  const pipeline = {
    ask() {},
    start() {},
    prepare: () => Promise.resolve(),
    get pending() {
      state.reads++
      return state.compiling
    },
    get ready() {
      return !state.compiling && !state.refused
    },
  } as unknown as PreparedPipeline<unknown>
  const made = askedPipelines(device, () => {}, true)
  made.compiled(pipeline)
  return { made, state }
}

test('a program started after the first image is looked at while it compiles, its landing told once, then nothing is walked', () => {
  const { device } = gatedDevice()
  noteFirstImage(device)
  const { made, state } = program(device)
  assert.equal(made.compiling(), true, 'compiling: the view drawn on')
  assert.equal(made.landed(), false, 'nothing landed yet')
  state.compiling = false
  assert.equal(made.compiling(), false, 'landed between two images: compiling no more')
  assert.equal(made.landed(), true, 'its landing told to the caller, which makes it its state')
  assert.equal(made.landed(), false, 'once')
  const read = state.reads
  for (let image = 0; image < 100; image++) {
    made.compiling()
    made.landed()
  }
  assert.equal(state.reads, read, 'a still view walks no pipeline')
})

test('a program refused keeps no view drawn, and lands nothing', () => {
  const { device } = gatedDevice()
  noteFirstImage(device)
  const { made, state } = program(device)
  Object.assign(state, { compiling: false, refused: true })
  assert.equal(made.compiling(), false, 'refused: no image owed')
  assert.equal(made.landed(), false, 'no cube to make with it')
})

/** A program whose compile lands (`land`) or is refused (`refuse`) when the test says. */
function compile() {
  let land!: () => void, refuse!: () => void
  const done = new Promise<void>((resolve, reject) => {
    land = resolve
    refuse = () => reject(new Error('refused'))
  })
  let pending = true
  const settle = () => void (pending = false)
  done.then(settle, settle)
  const pipeline = {
    ask() {},
    start() {},
    prepare: () => done,
    get pending() {
      return pending
    },
  } as unknown as PreparedPipeline<unknown>
  return { pipeline, land, refuse }
}

/** Programs asked on a gated device by a caller told of their settling, the times it was told. */
function telling() {
  const { device } = gatedDevice()
  const told = { count: 0 }
  const made = askedPipelines(
    device,
    () => {},
    true,
    () => told.count++,
  )
  return { device, made, told }
}

/** A program `made` starts (`compile`). */
function start(made: ReturnType<typeof askedPipelines>) {
  const started = compile()
  made.compiled(started.pipeline)
  return started
}

/** A program `made` starts and that lands, a turn given to its settling. */
async function landLater(made: ReturnType<typeof askedPipelines>) {
  start(made).land()
  await turns(1)
}

test('the programs started after the first image are told once they all settled, landed or refused; those asked before it never', async () => {
  const { device, made, told } = telling()
  const asked = start(made)
  noteFirstImage(device)
  const [first, second] = [start(made), start(made)]
  asked.land()
  first.land()
  await turns(1)
  assert.equal(told.count, 0, 'one still compiles: no view drawn for them yet')
  second.refuse()
  await turns(1)
  assert.equal(told.count, 1, 'all settled: told once, every view drawn again')
  await landLater(made)
  assert.equal(told.count, 2, 'one started later: told as it lands')
})

test('a group of programs wholly refused tells nothing — its passes draw on as they drew while it compiled —; one that lands later is told', async () => {
  const { device, made, told } = telling()
  noteFirstImage(device)
  const [first, second] = [start(made), start(made)]
  first.refuse()
  second.refuse()
  await turns(1)
  assert.equal(told.count, 0, 'refused, all: no view drawn for nothing')
  await landLater(made)
  assert.equal(told.count, 1, 'a landing is told')
})

test("a program started after the first image holds no frame, and a page's read waits for it: a flush ends on the image drawn with it", async () => {
  for (const told of [true, false]) {
    const { device } = gatedDevice()
    const made = askedPipelines(device, () => {}, true, told ? () => {} : undefined)
    noteFirstImage(device)
    const started = start(made)
    assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
    const read = swapsSettled(device)
    assert.ok(read, `a page's read waits for it (${told ? 'told' : 'read'} by its caller)`)
    let readDone = false
    void read.then(() => (readDone = true))
    await turns(1)
    assert.equal(readDone, false, 'not before it lands')
    started.land()
    await turns(1)
    assert.equal(readDone, true, 'once it landed')
    assert.equal(swapsSettled(device), undefined, 'nothing left to wait for')
  }
})

test('a caller told of its programs keeps none of them once they settled', async () => {
  const { device } = gatedDevice()
  const made = askedPipelines(
    device,
    () => {},
    true,
    () => {},
  )
  noteFirstImage(device)
  // Started, landed and dropped by the test: what still names it is the caller's.
  const dropped = (() => {
    const { pipeline, land } = start(made)
    land()
    return new WeakRef(pipeline)
  })()
  assert.ok(
    await collectUntil(() => dropped.deref() === undefined),
    'let go once settled, where it stayed until the close',
  )
  assert.equal(made.compiling(), false)
})

test('whether a landed capture owes a still view frames is read with nothing made', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const capture = createSkyLightCapture(
    device,
    () => {},
    DEFAULT_AIR_SHAPE,
    () => {},
  )
  await landUntil(land, () => capture.ready)
  assert.equal(capture.owed, true, 'landed: owed until a cube made with its programs is whole')
  assert.equal(capture.owed, true, 'read again, as an image reads it: the same answer')
  const least = leastHeapGrowth(() => void capture.owed)
  assert.ok(least < 50_000, `${least} bytes over ten thousand reads`)
  capture.dispose()
})
