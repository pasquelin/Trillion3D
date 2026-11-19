// A device whose images the pace's schedule cannot hold, played through the loop on the grid's
// display and queue (`paceGrid.fixture.ts`): the engine's own render scale holds the pace to four
// refreshes at 120 Hz while it can still lower its cost (`FramePace.bound`), which the grid's
// images, drawn at one scale, never do — every image late at its refresh. A miss moves the phase
// only where the phase can hold (`framePaceFlight.ts` `behind`): late again on the phase it set,
// the images are shown as their work ends and the frames spaced by the device's own time
// (`queues`), the CPU of the next beside the GPU of the last and no image waiting behind another —
// a frame costs the longer of its CPU and its GPU, never their sum. Where the loop waited for the
// device to run out each late image, 63 ms of GPU behind 13 of CPU began ten refreshes apart, and
// 30 behind 20 six and four in turn; where the admission of two images alone spaced them, each
// waited 43 ms on the device behind the one before.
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

/** `gpu` ms of GPU behind a lead of `cpu` ms at every image — `prologue` of them the page's own
 *  script before the engine's frame —, its answer `ANSWER_MS` late. */
const sustained = (gpu: number, cpu: number, prologue: number): Load => ({
  gpu: () => gpu,
  lead: () => cpu,
  answer: ANSWER_MS,
  prologue,
})

/** The frames begun in the window, each with the one before it. */
function pairsIn(shots: readonly Shot[]) {
  const begun = shots.filter((shot) => shot.at >= FROM_MS && shot.at < TO_MS)
  return begun.slice(1).map((shot, j) => ({ shot, before: begun[j] }))
}

/** The loop's images the device answers for as `shot`'s work is submitted, its own among them. */
const onDeviceAt = (shots: readonly Shot[], shot: Shot) =>
  inFlight(shots.slice(0, shots.indexOf(shot) + 1), shot.workAt, ANSWER_MS)

/** `[name, gpu, cpu, prologue, refreshes]`: the coastal city's driving load and its menu's, the
 *  driving load with its world's step before the engine's frame, and the refreshes between their
 *  frames — the GPU's own time rounded up to whole refreshes. */
const LOADS = [
  ['63 ms of GPU behind 13 of CPU', 63, 13, 0, 8],
  ['30 ms of GPU behind 20 of CPU', 30, 20, 0, 4],
  // Red where the lead was the engine's CPU time, 4 ms: frames begun a refresh late, nine apart.
  ['63 ms of GPU behind 13 of CPU, 9 of them the page’s', 63, 13, 9, 8],
] as const

/** How long `shot`'s work waited on the device behind the work before it, ms. */
const queued = (shot: Shot) => shot.workEnd - shot.gpu - shot.workAt

test('a device the schedule cannot hold: the frames begun at the GPU’s own time rounded up to whole refreshes, each while the device runs the one before, its work never waiting behind another, shown its CPU and GPU after it began', async () => {
  const stage = await createStage()
  for (const [name, gpu, cpu, prologue, refreshes] of LOADS) {
    const load = sustained(gpu, cpu, prologue),
      { shots } = await play(stage, display(HZ, END_S), load, guarded()),
      pairs = pairsIn(shots),
      steps = pairs.map(({ shot, before }) => shot.k - before.k)
    assert.ok(pairs.length > 10, `${name}: ${pairs.length + 1} frames begun in the window`)
    // Red where every late image held the next frame till the device ran it out (63 behind 13
    // begun ten refreshes apart, 30 behind 20 six and four in turn), and where the admission alone
    // spaced them (63 behind 13 seven and eight in turn).
    assert.deepEqual(new Set(steps), new Set([refreshes]), `${name}: begun ${steps.join(' ')}`)
    // No image waits on the device behind another: red where the admission alone spaced them,
    // each 43 ms behind the one before.
    const waits = pairs.map(({ shot }) => queued(shot))
    assert.ok(
      waits.every((ms) => ms <= PERIOD / 2),
      `${name}: waited ${waits.map(Math.round).join(' ')} ms on the device`,
    )
    // Each shown at the first refresh after its CPU and its GPU: one delay, no more.
    const delays = new Set(pairs.map(({ shot }) => shot.shown - shot.k)),
      [delay] = delays,
      least = Math.ceil((cpu + gpu) / PERIOD - 1e-9)
    assert.ok(
      delays.size === 1 && delay >= least && delay <= least + 1,
      `${name}: shown ${[...delays].join(' ')} refreshes after their frames, ${least} the least`,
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
