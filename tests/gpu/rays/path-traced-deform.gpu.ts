// The path tracer on a deformed mesh (#1867): its paths meet a skinned and morphed mesh where its pose puts its triangles — the scene
// trace's walk moves them by the pose (`stTrianglePoints`) and grows each node's box by how far the pose moves the triangles under
// it (`stNodeReach`). A post skinned by two joints and swollen by one target (`deformedPost.ts`) is path traced at the
// same samples and seed as its rigid twin, whose vertices the CPU put where the pose puts them:
// - at its bind pose, its image is its twin's: at most `TWIN_SHARE` of the pixels differ by more than `LEVELS`;
// - posed (its upper joint carried, its target at weight 1), its image is its posed twin's, within the same bound: every path meets
//   the posed triangles where they are;
// - posed, its image is not its twin's at rest: at least `CONTROL_SHARE` of the pixels differ — the proof sees a pose.
// Mutants, each red (to be run once on a GPU): the pose left out of the walk (`stTrianglePoints` reading the rest corners: the posed
// image is the rest's); the nodes not grown (`stNodeReach` answering 0: the moved top missed by its node's box, holes in the post);
// the target's moves skipped (`stSkinnedPoint` with no targets: the swelling lost).
//
//   node bench/dawn/proofs.ts tests/gpu/rays/path-traced-deform.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { channelDifference } from '../../kit/device/differingPixels.ts'
import type { PostKind } from './deformedPost.ts'

/** A pixel differs past this many levels in a colour channel. */
const LEVELS = 24
/** The most of the pixels a mesh and its twin may differ at: the edges a float's rounding moves. */
const TWIN_SHARE = 0.005
/** The fewest of the pixels a posed mesh and its twin at rest differ at. */
const CONTROL_SHARE = 0.02

/** The image of `kind`, captured once its path tracer gathered its samples and its world held. */
async function image(kind: PostKind) {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'pathTracedDeformPage.ts'),
    'pathTracedDeform',
  )) as typeof import('./pathTracedDeformPage.ts')
  const result = await runOnDawn(page.run, { kind, limit: 900 })
  assert.equal(result.error, undefined, result.error)
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.worldErrors, [], `${kind}: the world's own device raised no error`)
  assert.ok(result.hold?.[1], `${kind}: the world held after ${result.hold?.[0]} frames`)
  return result.pixels ?? []
}

/** The share of the pixels of `a` and `b` that differ past `LEVELS`. */
function differing(a: readonly number[], b: readonly number[]) {
  assert.equal(a.length, b.length, 'one image size')
  let count = 0
  for (let i = 0; i < a.length; i += 4) if (channelDifference(a, b, i) > LEVELS) count++
  return count / (a.length / 4)
}

test(
  'the path tracer meets a skinned and morphed mesh where its pose puts it, as its rigid twin',
  { timeout: 900_000 },
  async () => {
    const deformedRest = await image('deformed-rest'),
      twinRest = await image('twin-rest'),
      deformedPosed = await image('deformed-posed'),
      twinPosed = await image('twin-posed')
    const shares = {
      rest: differing(deformedRest, twinRest),
      posed: differing(deformedPosed, twinPosed),
      control: differing(deformedPosed, twinRest),
    }
    console.log(JSON.stringify(shares))
    assert.ok(
      shares.rest <= TWIN_SHARE,
      `at rest, ${shares.rest} of the pixels differ from the twin`,
    )
    assert.ok(
      shares.posed <= TWIN_SHARE,
      `posed, ${shares.posed} of the pixels differ from the twin`,
    )
    assert.ok(
      shares.control >= CONTROL_SHARE,
      `posed against the rest, only ${shares.control} differ`,
    )
  },
)
