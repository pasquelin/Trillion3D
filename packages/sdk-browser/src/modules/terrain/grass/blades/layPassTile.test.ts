// The words of the lay's pass (`layPass.ts`): on a terrain scaled up, the laid blades are written in its
// own metres, the eye taken into its tile there; the cuts the tile adds counted only where they moved;
// the grass laid as far off the clipmap as the terrain's material declares.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blades } from './bladesFrame.fixture.ts'
import { layDrawnReach, writeGrassLay, writeLayCuts, type GrassLayDraw } from './layPass.ts'
import { GRASS_LAY, LAY_ANGLES, LAY_SLACK, LAY_TILE } from './layWgsl.ts'
import { bladeSpace, createBladeSpace } from './blade.ts'
import { invertMatrix4 } from '../../../../../../math/src/matrix/matrix4Inverse.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'
import type { CheckedBlades } from '../grassOptions.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../../sdk-core/src/world/texture/texture.ts'

/** The terrain's material where it moves nothing: the slack alone. */
const flat = material.meshStandard()

/** A draw whose uniform's words are read in place, the frame of an eye at `eyeWorld` (its clip
 *  space the world's), and a box about it that lays pixels. */
function layAlone(eyeWorld: number[]) {
  const f = new Float32Array(GRASS_LAY.words),
    i = new Int32Array(f.buffer)
  const draw = {
    layUniform: { words: { f, i }, send() {} },
    layRect: new Float64Array(4),
    layRoughness: 0,
    ground: undefined,
  } as unknown as GrassLayDraw
  const frame = {
    clipToEye: IDENTITY_MATRIX4,
    worldToClip: IDENTITY_MATRIX4,
    eyeWorld,
    size: [64, 48] as const,
  }
  return { f, i, draw, frame, box: Float64Array.from([-0.5, -0.5, 0.5, 0.5, 0.5, 0.9]) }
}

test('on a terrain scaled up, the laid blades are written in its own metres, the eye taken into its tile there', () => {
  const { f: words, draw, frame, box } = layAlone([9000.5, 12, -3000.25])
  const { at } = GRASS_LAY,
    { width, height } = blades.blades
  for (const scale of [1, 2, 0.5]) {
    const m = Float64Array.from([scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, 100, 0, -50, 1]),
      inverse = new Float64Array(16),
      space = createBladeSpace()
    invertMatrix4(inverse, m)
    assert.ok(bladeSpace(space, m))
    assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, flat))
    const near = (got: number, want: number) =>
      assert.ok(
        Math.abs(got - want) <= 1e-6 * Math.max(1, Math.abs(want)),
        `${got} ≠ ${want} at ×${scale}`,
      )
    near(words[at.blade]!, (width[0] + width[1]) / 2 / scale)
    near(words[at.blade + 1]!, (height[0] + height[1]) / 2 / scale)
    // The eye in the terrain's metres: its tile's index whole, its place in it under a tile.
    const eye = [(9000.5 - 100) / scale, 12 / scale, (-3000.25 + 50) / scale]
    for (const [c, a] of [
      [0, 0],
      [2, 1],
    ] as const) {
      const tile = words[at.eyeTile + a]!,
        rest = words[at.eyeLocal + c]!
      assert.ok(Number.isInteger(tile) && rest >= 0 && rest < LAY_TILE)
      near(tile * LAY_TILE + rest, eye[c]!)
    }
    near(words[at.eyeLocal + 1]!, eye[1]!)
    // A surface off the ground by `LAY_SLACK` of the world's metres is its own: the terrain's; a
    // material that moves nothing adds nothing.
    near(words[at.ground]!, LAY_SLACK / scale)
    assert.equal(words[at.ground + 1], 0)
  }
})

test('the cuts the eye’s tile adds to the laid blades are counted where the tile or the blades’ size moved, and only there', () => {
  const eye = [7040.5, 3, -6811.25]
  const { f: words, i: signed, draw, frame, box } = layAlone(eye)
  const inverse = Float64Array.from(IDENTITY_MATRIX4),
    space = createBladeSpace()
  assert.ok(bladeSpace(space, IDENTITY_MATRIX4))
  const { at } = GRASS_LAY,
    cuts = (of: Int32Array | Float32Array, from: number): number[] =>
      Array.from(of.subarray(from, from + 4 * LAY_ANGLES))
  /** The cuts `writeLayCuts` counts for the words' own tile and blades. */
  const counted = () => {
    const want = { f: new Float32Array(GRASS_LAY.words), i: new Int32Array(GRASS_LAY.words) }
    writeLayCuts(
      want,
      words[at.eyeTile]!,
      words[at.eyeTile + 1]!,
      words[at.blade]!,
      words[at.blade + 1]!,
    )
    return want
  }
  /** The words' cuts against those counted for them. */
  const countedAgain = () => {
    const want = counted()
    assert.deepEqual(cuts(signed, at.cutWhole), cuts(want.i, at.cutWhole))
    assert.deepEqual(cuts(words, at.cutPart), cuts(want.f, at.cutPart))
  }
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, flat))
  countedAgain()
  assert.ok(cuts(signed, at.cutWhole).some((n) => n !== 0))
  // A step within the tile: the cuts left as they were, not counted again.
  words[at.cutPart] = -1
  eye[0] = 7041.75
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, flat))
  assert.equal(words[at.cutPart], -1, 'not counted again within the tile')
  // Into the next tile: counted again for it.
  eye[0] = 7040.5 + LAY_TILE
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, flat))
  countedAgain()
  // Blades of another size, in the same tile: counted again.
  words[at.cutPart] = -1
  const wider: CheckedBlades = { ...blades, blades: { ...blades.blades, width: [0.01, 0.02] } }
  assert.ok(writeGrassLay(draw, wider, frame, { inverse, space }, box, flat))
  countedAgain()
})

test('a terrain whose material moves its drawn surface lays the grass as far off the clipmap as it declares, in its own metres; one that moves nothing, none past the slack', () => {
  const scale = [2, 0.5, 1]
  // A plain material, a graph of a colour alone, a bound declared with no offset wired: nothing.
  const colour = material.graph('surface')
  colour.output('baseColor', colour.constant(0.2, 0.3, 0.1))
  for (const plain of [
    material.meshStandard(),
    material.meshStandard({ graph: colour }),
    material.meshStandard({ maxWorldPositionOffset: 0.5 }),
  ])
    assert.equal(layDrawnReach(plain, scale), 0)
  // A height map: its reach, `(1 − centre) · magnitude` or `centre · magnitude`, in its space.
  const relief = material.meshStandard({
    displacementMap: new Texture({ width: 2, height: 2 }),
    displacementMagnitude: 0.2,
    displacementCenter: 0.25,
  })
  assert.ok(Math.abs(layDrawnReach(relief, scale) - 0.15) < 1e-12)
  // Written again, read again.
  relief.displacementCenter = 1
  assert.ok(Math.abs(layDrawnReach(relief, scale) - 0.2) < 1e-12)
  // A world offset wired: √3 times its bound along each axis, over the least stretch.
  const sway = material.graph('surface')
  sway.output('baseColor', sway.constant(0.2, 0.3, 0.1))
  sway.output('worldPositionOffset', sway.multiply(sway.vertexNormal(), 0.1))
  const swaying = material.meshStandard({ graph: sway, maxWorldPositionOffset: 0.1 })
  assert.ok(Math.abs(layDrawnReach(swaying, scale) - (Math.sqrt(3) * 0.1) / 0.5) < 1e-12)
  // Written to the uniform beside the slack.
  const { f: words, draw, frame, box } = layAlone([10, 2, 10])
  const inverse = Float64Array.from(IDENTITY_MATRIX4),
    space = createBladeSpace()
  assert.ok(bladeSpace(space, IDENTITY_MATRIX4))
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, swaying))
  const { at } = GRASS_LAY
  assert.equal(words[at.ground], Math.fround(LAY_SLACK))
  assert.equal(words[at.ground + 1], Math.fround(Math.sqrt(3) * 0.1))
})
