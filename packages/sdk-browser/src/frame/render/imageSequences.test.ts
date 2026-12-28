// Two runs of one scenario on a fixed time step that reached its first view by loadings of other
// lengths draw on one phase from a restart of their sequences: the view cut, the noise clock new,
// counted from the next image; a world on the wall clock is refused it by name (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from './noiseFrame.fixture.ts'
import { imageSequences, restartImageSequences } from './imageSequences.ts'
import { dropTaaHistory } from '../../post/taa/landing.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { atImage } from '../loop/imageCount.fixture.ts'

/** A run whose loading moved a revision at each of its first `loaded` images, then — `calm` — stood
 *  still, or — not — kept landing a tile every fourth image, closer than a cycle of the noise, until
 *  the view moves; `restart` restarts its sequences ten images after the loading. Each image the
 *  temporal pass keeps advances the jitter's rank (`keepTaaImage`). The noise's index and the
 *  jitter's rank of the 40 images after: 20 of a still view, then 20 that move, as a scenario's first
 *  view and its turn. */
function play(loaded: number, calm: boolean, restart: boolean) {
  const moves = (frame: number) =>
    frame < loaded || frame >= loaded + 30 || (!calm && frame % 4 === 0)
  const world = session(moves)
  const { rt } = world
  const taa = rt.gpu.temporal!.frame
  const gate = rt.run.gate as unknown as { revisions: { view: number }; cutView(): void }
  gate.cutView = () => {
    gate.revisions.view++
    dropTaaHistory(taa)
  }
  ;(rt.context as { worldImageClock?: boolean }).worldImageClock = true
  const image = (frame: number, quiet = false) => {
    const { phase } = world.image(frame, quiet)
    const jitter = taa.sample
    taa.sample = (taa.sample + 1) % taa.phases
    return { noise: phase, jitter }
  }
  for (let frame = 0; frame < loaded + 10; frame++) image(frame)
  if (restart) restartImageSequences(rt)
  const drawn = []
  for (let frame = loaded + 10; frame < loaded + 50; frame++)
    drawn.push(image(frame, frame < loaded + 30))
  return {
    noise: drawn.map(({ noise }) => noise),
    jitter: drawn.map(({ jitter }) => jitter),
  }
}

test('runs whose loadings took other lengths draw on one phase once their sequences restart, the noise and the jitter', () => {
  for (const calm of [true, false]) {
    const short = play(290, calm, true),
      long = play(291, calm, true)
    assert.deepEqual(short, long, calm ? 'a calm loading' : 'a loading that never calms')
    assert.equal(short.noise[0], 0, 'the first image after the restart draws the first phase')
    assert.equal(short.jitter[0], 0, 'and the jitter its first rank')
  }
})

test('without a restart, the jitter counts from the light’s start, and the noise from the loading where it never calms for a cycle', () => {
  // A calm view anchors its noise itself, on its final image (`beginNoiseImage`): the loading's
  // length does not reach it. The jitter's rank counts every image since its history was last
  // dropped, the loading's among them.
  const short = play(290, true, false),
    long = play(291, true, false)
  assert.deepEqual(short.noise, long.noise, 'a calm view anchors its own noise')
  assert.notDeepEqual(short.jitter, long.jitter, 'the jitter is one rank apart')
  // Tiles landing closer than a cycle keep the burst the loading began: the noise counts from it.
  assert.notDeepEqual(play(290, false, false).noise, play(291, false, false).noise)
})

// The restart counts the noise from the images counted (`run.images`, what `noiseFrame` subtracts
// it from), never the session's frame, which a loading's frames not drawn put ahead of them (#1618).
test('a restart anchors the noise on the images counted, not on the frame', () => {
  const world = session()
  ;(world.rt.context as { worldImageClock?: boolean }).worldImageClock = true
  ;(world.rt.run.gate as unknown as { cutView(): void }).cutView = () => {}
  for (let image = 0; image < 5; image++) world.image(image)
  assert.notEqual(world.rt.run.frame, world.rt.run.images, 'frames not drawn before the images')
  restartImageSequences(world.rt)
  assert.equal(world.rt.run.gate.hold.noise.anchor, world.rt.run.images)
})

test('a world on the wall clock is refused a restart by name, its view left uncut', () => {
  const { rt } = session()
  let cuts = 0
  ;(rt.run.gate as unknown as { cutView(): void }).cutView = () => cuts++
  assert.throws(() => restartImageSequences(rt), {
    name: 'EngineError SEQUENCES_NOT_FIXED',
    code: 'SEQUENCES_NOT_FIXED',
  })
  assert.equal(cuts, 0)
})

test('the indices an image draws from are read in place, −1 for what the session lacks', () => {
  const { rt } = session()
  const real = Float64Array.of(2.5),
    world = Float64Array.of(1.25)
  Object.assign(rt, {
    services: { residency: { arrivals: 7 } },
    vis: {},
    context: { realClock: real, worldClock: world },
  })
  atImage(rt.run, 12)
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
