// The reflection target and the front layer hold their light under the image's pre-exposure (#1679): a reflection brighter than their
// half floats hold (65504) is written pre-exposed by every writer and read back whole by the opaque resolve (`unPreExposed`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { composeWgsl } from '../screenSpaceTracing/composeWgsl.ts'
import { NO_LOCAL_LIGHT_WGSL, reflectionResolveWgsl } from './weight.ts'

type V = number[]
/** A red face under a bright sky, as the scene's light: past the half float's greatest. */
const BRIGHT = 193000
const NOW = 1e-3

test('the screen traces’ composition writes the target under the pre-exposure: a bright reflection does not clip', () => {
  const stored: V[] = []
  const traced = {}
  const flags = {}
  const normals = {}
  const { composeCompute } = shaderRun<{ composeCompute: (id: V) => void }>(
    composeWgsl(),
    ['composeCompute'],
    {
      ssView: { size: [4, 4, 0.25, 0.25], tileSpecular: [0, 0, 0, NOW] },
      surfaceFlags: flags,
      surfaceNormals: normals,
      tracedImage: traced,
      targetOut: {},
      hizOpaqueDepth: () => 0.5,
      ssFarDepth: () => false,
      ssUnlit: () => false,
      ssScreenOfPixel: () => [0, 0],
      ssWorldAt: () => [0, 0, 0],
      ssCameraVector: () => [0, 0, -1],
      // The rays answered all of it (alpha one): the environment adds nothing.
      reflectionEnvironment: () => [BRIGHT, BRIGHT, BRIGHT],
      textureLoad: (texture: object) =>
        texture === traced ? [BRIGHT * NOW, 0, 0, 1] : texture === normals ? [0, 1, 0, 0.1] : 0,
      textureStore: (_: unknown, __: V, ___: number, value: V) => void stored.push(value),
    },
  )
  composeCompute([1, 1, 0])
  assert.equal(stored.length, 1)
  assert.ok(stored[0]![0]! < 65504, `kept under the half floats’ greatest: ${stored[0]}`)
  assert.ok(
    Math.abs(stored[0]![0]! / NOW - BRIGHT) <= 1e-3 * BRIGHT,
    `the light whole: ${stored[0]}`,
  )
})

test('the opaque resolve reads the target’s light out of the pre-exposure, its alpha as it is', () => {
  const { resolvedReflectionTexel } = shaderRun<{ resolvedReflectionTexel: (coord: V) => V }>(
    reflectionResolveWgsl(NO_LOCAL_LIGHT_WGSL).resolvedReflectionWgsl,
    ['resolvedReflectionTexel'],
    {
      view: { preExposure: [NOW, 1, 0, 0] },
      reflectionTarget: {},
      surfaceModel: 0,
      surfaceReflects: () => true,
      textureLoad: () => [BRIGHT * NOW, 0.5 * BRIGHT * NOW, 0, 0.75],
    },
  )
  const read = resolvedReflectionTexel([1, 1])
  assert.ok(Math.abs(read[0]! - BRIGHT) <= 1e-3 * BRIGHT, `${read}`)
  assert.ok(Math.abs(read[1]! - 0.5 * BRIGHT) <= 1e-3 * BRIGHT, `${read}`)
  assert.equal(read[3], 0.75, 'the share the rays answered')
})
