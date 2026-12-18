// A surface reads the fog volume at its point's view depth (`fogVolumeLookup`), run as shipped: a point behind the volume's eye
// — a face of a live sky-light capture looks every way, behind the camera too — has a depth below zero, whose slice is not a number
// (the log of a negative), and the cubic filter, the default, carries it through the fade-in to the image (#1676). It reads none of
// the volume, as a point before its start; a point ahead reads it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fogBlockOf } from './fog/readWgsl.ts'
import { camera, EYE, image, viewBlockOf } from './fogVolumeRun.fixture.ts'
import { fogRun } from './fogShaderRun.fixture.ts'

const FOG = { baseDensity: 0.01, falloff: 0, volumetric: { reach: 20, startAt: 4 } }

/** The volume's read along `toward`, from the eye, its every cell the same half-lit air. */
function lookup(toward: number[]) {
  const resources = {
    block: fogBlockOf({ group: 0, volume: 1, sampler: 2 }),
    scope: { fogVolume: {}, fogSampler: {}, textureSampleLevel: () => [0.1, 0.2, 0.3, 0.5] },
  }
  const fogView = viewBlockOf(image(camera(EYE), FOG.volumetric))
  return fogRun<{ fogVolumeLookup: (toward: number[]) => number[] }>(FOG, ['fogVolumeLookup'], {
    resources,
    fogView,
  }).fogVolumeLookup(toward)
}

test('a point behind the volume’s eye reads none of it; one ahead past its start reads it', () => {
  assert.deepEqual(lookup([0, 0, 1e11]), [0, 0, 0, 1], 'behind the eye')
  const ahead = lookup([0, 0, -10])
  assert.ok(ahead.every(Number.isFinite) && ahead[3]! < 1, `ahead: ${ahead}`)
})
