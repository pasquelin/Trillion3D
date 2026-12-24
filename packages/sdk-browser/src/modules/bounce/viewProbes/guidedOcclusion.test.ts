// The near occlusion under guided rays (`viewProbeGuidedRays`): the light is held over more images for the rays it spares, but the
// occlusion traces as many as ever. Held over the light's count, a contact shadow under an object that moved on faded over up to sixteen
// times more images.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { LONGEST, temporalPixel } from '../../../lighting/bounce/temporalPixel.fixture.ts'
import { VIEW_PROBE_FLAGS as F } from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { youngShader } from './youngWgsl.ts'

const LENGTHENED = 160
const FLAGS = F.temporal | F.occlusion | F.occlusionTemporal | F.youngHistory

test('the occlusion enters its history at the share it enters without guided rays, and counts the same images; the light’s alone is longer', () => {
  for (const clamp of [0, 1]) {
    const pixel = {
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 0, 1, 1],
      hood: [
        [0, 0, 1, 1],
        [0, 0, 0, 0.5],
      ],
      clamp,
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 0, 1, 0.25], counts: [40, 0, LONGEST] },
    }
    const plain = temporalPixel(pixel, FLAGS)
    const guided = temporalPixel(pixel, FLAGS, LENGTHENED)
    assert.equal(guided.word[3], plain.word[3], 'the same occlusion')
    assert.equal((guided.shading[1]! >> 8) & 15, LONGEST, 'over the images asked')
    assert.ok(guided.light[0]! < plain.light[0]!, 'the light over more')
  }
})

test('the young history settles at the images asked: a short history is not filtered for ever', () => {
  const settled = (guided: boolean, counts: number) =>
    shaderRun<{ spYoungSettled: () => number }>(youngShader(true, guided), ['spYoungSettled'], {
      sp: { counts: [counts, 0, 0, 0], frames: [0, 3, 0, 0] },
    }).spYoungSettled()
  assert.equal(settled(false, 3), 3)
  assert.equal(settled(true, 48), 3)
})
