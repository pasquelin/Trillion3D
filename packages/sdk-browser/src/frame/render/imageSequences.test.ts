// Two runs of one scenario on a fixed time step that reached its first view by loadings of other
// lengths draw on one phase from a restart of their sequences: the view cut, the noise clock new,
// counted from the next image; a world on the wall clock is refused it by name (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from './noiseFrame.fixture.ts'
import { imageSequences, restartImageSequences } from './imageSequences.ts'
import { dropTaaHistory } from '../../post/taa/landing.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** A run whose loading moved a revision at each of its first `loaded` images, then stood still for
 *  ten; `restart` restarts its sequences there. The noise phases of the 40 images after: 20 still,
 *  then 20 that move, as a scenario's first view and its turn. */
function play(loaded: number, restart: boolean) {
  const world = session((frame) => frame < loaded || frame >= loaded + 30)
  const { rt } = world
  const gate = rt.run.gate as unknown as { revisions: { view: number }; cutView(): void }
  gate.cutView = () => {
    gate.revisions.view++
    dropTaaHistory(rt.gpu.temporal?.frame)
  }
  ;(rt.context as { worldImageClock?: boolean }).worldImageClock = true
  for (let frame = 0; frame < loaded + 10; frame++) world.image(frame)
  if (restart) restartImageSequences(rt)
  const phases: number[] = []
  for (let frame = loaded + 10; frame < loaded + 50; frame++)
    phases.push(world.image(frame, frame < loaded + 30).phase)
  return phases
}

test('runs whose loadings took other lengths draw on one noise phase once their sequences restart', () => {
  const short = play(290, true),
    long = play(331, true)
  assert.deepEqual(short, long)
  assert.equal(short[0], 0, 'the first image after the restart draws the first phase')
  assert.notDeepEqual(play(290, false), play(331, false), 'without it they draw on two')
})

test('a world on the wall clock is refused a restart by name, its view left uncut', () => {
  const { rt } = session()
  let cuts = 0
  ;(rt.run.gate as unknown as { cutView(): void }).cutView = () => cuts++
  assert.throws(() => restartImageSequences(rt), { name: 'EngineError', code: 'SEQUENCES_NOT_FIXED' })
  assert.equal(cuts, 0)
})

test("the indices an image draws from are read in place, −1 for what the session lacks", () => {
  const { rt } = session()
  const real = Float64Array.of(2.5),
    world = Float64Array.of(1.25)
  Object.assign(rt, {
    services: { residency: { arrivals: 7 } },
    vis: {},
    context: { realClock: real, worldClock: world },
  })
  rt.run.frame = 12
  const taa = rt.gpu.temporal!.frame
  taa.sample = 3
  taa.accumulated = 9
  assert.deepEqual(imageSequences(rt as WebgpuPagesRuntime), {
    pages: 7,
    tiles: -1,
    image: 12,
    real: 2.5,
    world: 1.25,
    noise: 12,
    jitter: 3,
    history: 9,
    feedback: -1,
  })
})
