import test from 'node:test'
import assert from 'node:assert/strict'
import { Material } from './material.ts'
import { GRAPH_OUTPUTS, WATER_OUTPUTS, isWaterGraph, outputActive } from './graph/outputs.ts'

test('a surface that is not lit reads its emission, opacity, mask and offset alone; a refraction is an output', () => {
  const read = (lit: boolean) =>
    (Object.keys(GRAPH_OUTPUTS) as (keyof typeof GRAPH_OUTPUTS)[]).filter((name) =>
      outputActive('surface', name, { blend: 'blend', lit }),
    )
  assert.deepEqual(read(false), ['emissive', 'opacity', 'worldPositionOffset', 'pixelDepthOffset'])
  assert.ok(read(true).includes('baseColor') && read(true).includes('refraction'))
  assert.deepEqual(GRAPH_OUTPUTS.refraction, { type: 'f1', fallback: [1] })
  assert.equal(
    outputActive('volume', 'baseColor', { blend: 'opaque', lit: false }),
    true,
    'the other domains read what they list',
  )
  assert.equal(outputActive('surface', 'opacityMask', { blend: 'mask', lit: false }), true)
  // The refraction is read only where the transparent pass draws the surface.
  assert.equal(
    outputActive('surface', 'refraction', { blend: 'opaque', translucent: false }),
    false,
  )
  assert.equal(outputActive('surface', 'refraction', { blend: 'opaque', translucent: true }), true)
})

test('a graph’s opacity mask has a clip value and a dither switch of the material, both unset by default', () => {
  const plain = new Material('meshStandard')
  assert.equal(plain.opacityMaskClipValue, undefined, 'unset: its alpha test, else 0.3333')
  assert.equal(plain.ditherOpacityMask, false)
  assert.equal(plain.normalCurvatureToRoughness, false)
  assert.equal(plain.twoSidedPasses, false, 'one pass for a double-sided blend unless it asks two')
  assert.equal(new Material('meshStandard', { twoSidedPasses: true }).twoSidedPasses, true)
  assert.equal(
    new Material('meshStandard', { normalCurvatureToRoughness: true }).normalCurvatureToRoughness,
    true,
  )
  const named = new Material('meshStandard', { opacityMaskClipValue: 0.6, ditherOpacityMask: true })
  assert.deepEqual([named.opacityMaskClipValue, named.ditherOpacityMask], [0.6, true])
  const copy = named.clone()
  assert.deepEqual([copy.opacityMaskClipValue, copy.ditherOpacityMask], [0.6, true])
  let heard = 0
  plain._listeners.subscribe(() => heard++)
  plain.opacityMaskClipValue = 0.2
  plain.ditherOpacityMask = true
  assert.equal(heard, 2, 'a write is a change its wearers hear')
})

test('a graph’s world position offset is a vector output of zero, read by every surface, its greatest offset and its always switch the material’s', () => {
  assert.deepEqual(GRAPH_OUTPUTS.worldPositionOffset, { type: 'f3', fallback: [0, 0, 0] })
  for (const blend of ['opaque', 'mask', 'blend'] as const)
    for (const lit of [true, false])
      assert.equal(outputActive('surface', 'worldPositionOffset', { blend, lit }), true)
  assert.equal(outputActive('volume', 'worldPositionOffset', { blend: 'opaque' }), false)
  const plain = new Material('meshStandard')
  assert.deepEqual(
    [plain.maxWorldPositionOffset, plain.alwaysEvaluateWorldPositionOffset],
    [0, false],
    'no greatest offset, not always',
  )
  const named = new Material('meshStandard', {
    maxWorldPositionOffset: 2,
    alwaysEvaluateWorldPositionOffset: true,
  })
  const copy = named.clone()
  assert.deepEqual([copy.maxWorldPositionOffset, copy.alwaysEvaluateWorldPositionOffset], [2, true])
  // The object’s switches (evaluate, distance, motion) are the node’s (`Object3D`), never the material’s.
  assert.ok(!('evaluateWorldPositionOffset' in plain))
  assert.ok(!('worldPositionOffsetDisableDistance' in plain))
  assert.ok(!('worldPositionOffsetWritesVelocity' in plain))
  let heard = 0
  plain._listeners.subscribe(() => heard++)
  plain.maxWorldPositionOffset = 1
  plain.alwaysEvaluateWorldPositionOffset = true
  assert.equal(heard, 2, 'a write is a change its wearers hear')
})

test('a graph that wires a water output is single-layer water, which reads the outputs of its volume, its opacity and its refraction', () => {
  assert.deepEqual(
    WATER_OUTPUTS.map((name) => GRAPH_OUTPUTS[name]),
    [
      { type: 'f3', fallback: [0, 0, 0] },
      { type: 'f3', fallback: [0, 0, 0] },
      { type: 'f1', fallback: [0] },
      { type: 'f3', fallback: [1, 1, 1] },
    ],
    'the reference node’s defaults: no scattering, no absorption, an isotropic phase, no colour scale',
  )
  assert.equal(isWaterGraph({ baseColor: 1 }), false)
  assert.equal(isWaterGraph({ baseColor: 1, phaseG: 1 }), true)
  assert.equal(isWaterGraph(undefined), false)
  for (const name of WATER_OUTPUTS) {
    assert.equal(outputActive('surface', name, { blend: 'opaque' }), false, 'not water: ignored')
    assert.equal(outputActive('surface', name, { blend: 'opaque', water: true }), true)
    assert.equal(outputActive('surface', name, { blend: 'opaque', water: true, lit: false }), false)
  }
  // The coverage of the base material over the water and the refraction are the water's, opaque as it is.
  assert.equal(outputActive('surface', 'opacity', { blend: 'opaque', water: true }), true)
  assert.equal(
    outputActive('surface', 'refraction', { blend: 'opaque', translucent: false, water: true }),
    true,
  )
})
