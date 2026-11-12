// The classic shadow maps (`shadowVirtualEnable` off) cast their shadows where their lights put them. Their casters are
// drawn into the atlas (`classic/atlas/atlasRaster.ts`) and joined to the pool.
// The page (`classicAtlasPage.ts`) plays a wall, four still casters and a mover under a shadowed sun, point lamp and
// spot, on two devices. The mover steps, its surface turns two-sided at one step (from then on the table holds a
// two-sided row), it steps on and stops. Every wait is bounded in frames and named, and the page prints a line as each
// step starts and ends, so a log names where a play stopped.
// A still view rests: once opened, and once stopped past the frames the mover stays dynamic
// (`shadowCacheFramesStaticThreshold`), the engine holds its frame within `HELD_WITHIN` frames, the held image read.
// At every step:
// - every wall pixel the CPU's ray test reads holds the share it gives (`classicAtlasRays.ts`), in the suns' mask and in
//   the local lights'. That test is exact where it reads: squares parallel to the wall cast squares, and a pixel is read
//   only well inside a shadow or well outside them all, never on an edge.
//   It is chosen over the same scene drawn with virtual shadows, whose filter, texels and biases differ: that
//   comparison holds only within a tolerance.
// - the wall the mover's step uncovered reads lit (no trail) and the wall it covered reads shadowed;
// - both devices draw one image and one mask, word for word;
// - over the play, each light's shadow and its light are both read (a step need not read each: a caster hides its own
//   shadow from the camera but for a sliver at an edge);
// - the casters' pipelines bound are the tiers the table holds:
//   - the one-sided family's four, in the atlas, while every surface is one-sided;
//   - both families' eight from then on, by the pool raster in the frame the atlas's two-sided tiers compile, then in
//     the atlas.
// Each step is printed as a line: its tiers, its digests on both devices, each light's pixels read, the wrong ones, the
// trail's and lead's pixels, and whether the engine held its frame (with the hold's reasons and the shadows' and the
// textures' terms at a steady step it did not).
//
//   node bench/dawn/proofs.ts tests/gpu/shadows/classic-atlas.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { ClassicAtlasProof, Step } from './classicAtlasPage.ts'

/** The tiers of the one-sided family, and of both: four corner tiers a family (`renderParamsWgsl.ts`). */
const ONE_SIDED = [0, 1, 2, 3],
  BOTH = [0, 1, 2, 3, 4, 5, 6, 7]
/** The steps a still view is read at: opened, the mover never moved; stopped, the mover cached as static again. */
const STEADY = ['opened, steady', 'stopped, steady'] as const

/** What the test reads of a step: every pixel right, the mover's shadow neither left behind nor late. */
function assertRead(step: string, s: Step) {
  assert.deepEqual(s.wrong, { sun: 0, lamps: 0 }, `${step}: read wrong ${JSON.stringify(s.first)}`)
  assert.equal(s.trail.wrong + s.lead.wrong, 0, `${step}: the mover's shadow left behind or late`)
}

/** The play is not idle: each light's shadow and its light are both read, the point lamp's shadow in its cube's face
 *  towards the wall (−z, the fifth) among them. A step need not read each: from the camera a caster hides its own
 *  shadow but for a sliver at an edge, which the test reads only for some places of the mover. */
function assertReadOverPlay(steps: readonly Step[]) {
  for (const light of ['sun', 'spot', 'point'] as const) {
    const blocked = steps.reduce((sum, s) => sum + s[light].blocked, 0)
    const open = steps.reduce((sum, s) => sum + s[light].open, 0)
    assert.ok(blocked > 0 && open > 0, `${light} over the play: blocked ${blocked}, open ${open}`)
  }
  const wall = steps.reduce((sum, s) => sum + s.point.faces[5]!, 0)
  assert.ok(wall > 0, "no shadow read in the lamp's face towards the wall")
}

test('classic shadows stand where their lights put them, alike on two devices', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'classicAtlasPage.ts'),
    'classicAtlas',
  )) as PageProofResult & ClassicAtlasProof
  assertSoundProof(result)
  const { first, again } = result
  assert.ok(first && again, 'both plays ran')
  const names = Object.keys(first.steps)
  for (const step of names) {
    const other = again.steps[step]
    const second = { image: other?.image, masks: other?.masks }
    console.log(JSON.stringify({ step, ...first.steps[step], again: second }))
  }
  assert.deepEqual(Object.keys(again.steps), names)
  const switched = names.indexOf('switched')
  assert.ok(switched > 0, 'the play turns the mover two-sided')
  let [trail, lead] = [0, 0]
  names.forEach((step, k) => {
    const s = first.steps[step]!,
      o = again.steps[step]!
    assert.equal(o.image, s.image, `${step}: the image on the second device`)
    assert.equal(o.masks, s.masks, `${step}: the masks on the second device`)
    assertRead(step, s)
    assertRead(step, o)
    if (k === switched) {
      const drawn = [...new Set([...s.tiers.atlas, ...s.tiers.pool])].sort((p, q) => p - q)
      assert.deepEqual(drawn, BOTH, `${step}: both families drawn, by the atlas or the pool raster`)
    } else {
      const atlas = k < switched ? ONE_SIDED : BOTH
      assert.deepEqual(s.tiers, { atlas, pool: [] }, `${step}: the tiers drawn`)
    }
    trail += s.trail.samples
    lead += s.lead.samples
  })
  for (const play of [first, again]) {
    assertReadOverPlay(names.map((step) => play.steps[step]!))
    for (const step of STEADY) {
      const { held, why, rest } = play.steps[step]!
      assert.ok(held, `${step}: the still view never held: ${JSON.stringify({ why, rest })}`)
    }
  }
  // The test is not idle: the mover's steps uncover and cover wall it reads, and each draws another image.
  assert.ok(trail > 0 && lead > 0, `trail ${trail}, lead ${lead}`)
  const moves = names.filter((step) => /^(moved|switched)/.test(step))
  const images = new Set(moves.map((step) => first.steps[step]!.image))
  assert.equal(images.size, moves.length, 'each step of the mover draws another image')
})
