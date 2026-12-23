// Where thin water reads what lies behind it: the shipped volume run over the uniforms two images leave, of a session's
// water drawn at each size, at and below its display, for each downsample of the copy. Over a flat bed 50 cm under still water, the
// read stands off the pixel by the bend's law, in pixels of the display, whatever the image is drawn at.
import test from 'node:test'
import assert from 'node:assert/strict'
import { VIEW } from '../../blend/viewLayout.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { waterSession } from './waterSession.fixture.ts'
import { WATER_AT } from './waterLayout.ts'
import { WATER_VOLUME_WGSL } from './waterVolumeWgsl.ts'

/** The bed's depth under the water and the water's from the eye, in metres; the index of the water. */
const DEPTH = 0.5,
  SURFACE = 4,
  IOR = 1.33
/** The still water's normal, up, in a view that looks 45° down and is rolled by 30°: it leans in both of its axes. */
const UP = [0, 1, 0],
  LEAN = { right: Math.SQRT1_2 * 0.5, up: Math.SQRT1_2 * Math.cos(Math.PI / 6) }
/** What the law bends a unit of the normal by, in pixels of the display for each of its pixels of focal length: the
 *  distortion's scale, four times. */
const BEND = 4 * 0.00023 * (IOR - 1)
/** The shift the gather's place takes, in texels of the copy. */
const SHIFT = 0.5 / 256

/** Where the water of `session`'s last image reads what lies behind the image's middle, in display pixels from it. */
function readOffset(session: ReturnType<typeof waterSession>, ior: number) {
  const { gpu, blendState } = session.rt,
    { paramWords } = blendState.waterTargets!,
    { viewPacked } = blendState
  const word = (from: Float32Array, at: number, count: number) => [...from.subarray(at, at + count)]
  const scene = word(paramWords, WATER_AT.scene, 4),
    middle = gpu.targetSize.map((side) => side / 2),
    places: number[][] = [],
    waterDepth = {}
  const { waterVolume } = shaderRun<{ waterVolume: (...args: unknown[]) => { depth: number } }>(
    WATER_VOLUME_WGSL,
    ['waterVolume'],
    {
      uni: {
        viewRight: [0, LEAN.right, 0, viewPacked[VIEW.viewRight + 3]],
        viewUp: [0, LEAN.up, 0, viewPacked[VIEW.viewUp + 3]],
        viewport: [...gpu.targetSize],
        preExposure: 1,
      },
      water: {
        inverseViewProjection: new Mat(word(paramWords, WATER_AT.inverseViewProjection, 16)),
        clipW: word(paramWords, WATER_AT.clipW, 4),
        scene,
        bounds: word(paramWords, WATER_AT.bounds, 4),
        displayTexel: word(paramWords, WATER_AT.displayTexel, 2),
        modes: [0, 0, 0, blendState.waterTargets!.factor],
      },
      ...{ waterDepth, waterColor: {}, waterMask: {}, waterPoint: null },
      textureGather: (_: number, from: object, __: unknown, at: number[]) => {
        if (from === waterDepth) places.push(at)
        return Array(4).fill(SURFACE + DEPTH)
      },
    },
  )
  const none = [0, 0, 0],
    sun = { illuminance: none, toward: UP, shadow: 1, color: none },
    fragment = { position: [...middle, 0.5, 1], view: [0, 1, 1] }
  const out = waterVolume(
    ...[fragment, SURFACE, 0, UP, [0, Math.SQRT1_2, Math.SQRT1_2], 0.5, ior],
    ...[none, none, 0, [1, 1, 1], sun, none, none, 1, false],
  )
  assert.ok(Math.abs(out.depth - DEPTH * 100) < 1e-6, 'the bed is read')
  assert.equal(places.length, 2, 'read at the pixel, then where the refraction moved it')
  return places[1]!.map((at, i) => {
    const read = (at / scene[2 + i]! - SHIFT) / scene[i]!
    return (read - 0.5) * gpu.displaySize[i]!
  })
}

for (const viewport of [
  [640, 360],
  [1920, 1080],
])
  for (const renderScale of [1, 0.5])
    for (const thinWaterRefractionDownsample of [1, 2])
      test(`still water bends its bed by the law's pixels on ${viewport.join(' × ')} at ${renderScale}, copied at 1/${thinWaterRefractionDownsample}`, async () => {
        const session = waterSession({ thinWaterRefractionDownsample }, true, undefined, {
          viewport: viewport as [number, number],
          renderScale,
        })
        try {
          await session.backend.prepare()
          await session.draw(4)
          const { gpu, run } = session.rt
          assert.deepEqual([...gpu.displaySize], viewport)
          assert.equal(gpu.targetSize[0], viewport[0]! * renderScale)
          assert.equal(session.rt.blendState.waterTargets!.factor, thinWaterRefractionDownsample)
          // A pixel's focal length is the same across and down.
          const focal = run.gate.cam.projection[0]! * viewport[0]!
          const want = [BEND * LEAN.right * focal, -BEND * LEAN.up * focal]
          readOffset(session, IOR).forEach((at, i) =>
            assert.ok(Math.abs(at - want[i]!) < 1e-3, `${at} pixels for ${want[i]}, axis ${i}`),
          )
          for (const at of readOffset(session, 1)) assert.ok(Math.abs(at) < 1e-3, 'an index of 1')
        } finally {
          await session.close()
        }
      })
