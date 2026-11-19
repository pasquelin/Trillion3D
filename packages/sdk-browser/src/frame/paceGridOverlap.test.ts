// A device whose images the pace's schedule cannot hold, played through the loop on the grid's
// display and queue (`paceGrid.fixture.ts`): the engine's own render scale holds the pace to four
// refreshes at 120 Hz while it can still lower its cost (`FramePace.bound`), which the grid's
// images, drawn at one scale, never do — every image late at its refresh. A miss moves the phase
// only where the phase can hold (`framePaceFlight.ts` `behind`): late again on the phase it set,
// the frame after an image is encoded while the device runs it, admitted alone (`deviceSaturated`),
// so a frame costs the longer of its CPU and its GPU, never their sum — where the loop waited for
// the device to run out each late image, 63 ms of GPU behind 13 of CPU began ten refreshes apart,
// and 30 behind 20 six and four in turn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { play } from './paceGrid.fixture.ts'
import { createStage, type Load } from './paceGridStage.fixture.ts'
import { display, inFlight, type Shot } from './paceGridQueue.fixture.ts'
import { createScaleControl } from './scale/scaleControl.ts'
import { maxOf } from '../../../math/src/sequence/lists.ts'
import { DAG_READBACK_SLOTS } from '../geometry/dag/layout.ts'

/** The display, its refresh, ms; the run, s, and the window judged once the pace has opened, ms. */
const HZ = 120,
  PERIOD = 1000 / HZ,
  END_S = 8,
  FROM_MS = 3000,
  TO_MS = 7500
/** How long after an image's work the device's answer comes, ms: the median the loop measured. */
const ANSWER_MS = 5

/** The engine's own render scale on the bench's page-size buffer (`scale/scaleGuarded.test.ts`):
 *  guarded, it aims at 30 images a second and holds the pace to its four refreshes at 120 Hz while
 *  it can still go down (`scale/scaleAim.ts` `boundOf`). */
function guarded() {
  const control = createScaleControl(undefined)
  control.fit(4112, 2294)
  return control
}

/** `gpu` ms of GPU behind a CPU lead of `cpu` ms at every image, its answer `ANSWER_MS` late. */
const sustained = (gpu: number, cpu: number): Load => ({
  gpu: () => gpu,
  lead: () => cpu,
  answer: ANSWER_MS,
})

/** The frames begun in the window, each with the one before it. */
function pairsIn(shots: readonly Shot[]) {
  const begun = shots.filter((shot) => shot.at >= FROM_MS && shot.at < TO_MS)
  return begun.slice(1).map((shot, j) => ({ shot, before: begun[j] }))
}

/** The loop's images the device answers for as `shot`'s work is submitted, its own among them. */
const onDeviceAt = (shots: readonly Shot[], shot: Shot) =>
  inFlight(shots.slice(0, shots.indexOf(shot) + 1), shot.workAt, ANSWER_MS)

/** `[name, gpu, cpu]`: the coastal city's driving load, and its menu's. */
const LOADS = [
  ['63 ms of GPU behind 13 of CPU', 63, 13],
  ['30 ms of GPU behind 20 of CPU', 30, 20],
] as const

test('a device the schedule cannot hold: each frame begun while the device runs the one before, the interval the GPU’s own time rounded up to whole refreshes and one more at most, two images on the device at most', async () => {
  const stage = await createStage()
  for (const [name, gpu, cpu] of LOADS) {
    const { shots } = await play(stage, display(HZ, END_S), sustained(gpu, cpu), guarded()),
      pairs = pairsIn(shots),
      steps = pairs.map(({ shot, before }) => shot.k - before.k),
      most = Math.ceil(gpu / PERIOD) + 1
    assert.ok(pairs.length > 10, `${name}: ${pairs.length + 1} frames begun in the window`)
    // Red where every late image held the next frame till the device ran it out: 63 behind 13
    // begun ten refreshes apart, 30 behind 20 six and four in turn.
    assert.ok(
      steps.every((step) => step <= most),
      `${name}: begun ${steps.join(' ')} refreshes apart, ${most} at most`,
    )
    // The CPU of each frame while the GPU runs the image before: begun before that image's work
    // ends — red where each began once the device had run the one before out.
    const alone = pairs.filter(({ shot, before }) => shot.cpuEnd - shot.lead >= before.workEnd)
    assert.deepEqual(
      alone.map(({ shot }) => shot.k),
      [],
      `${name}: frames begun on an idle device`,
    )
    const held = maxOf(pairs.map(({ shot }) => onDeviceAt(shots, shot)))
    assert.ok(held <= DAG_READBACK_SLOTS, `${name}: ${held} images on the device`)
    assert.ok(
      pairs.every(({ shot }) => Number.isFinite(shot.shown)),
      `${name}: every image shown`,
    )
  }
})
