// The share of its refraction a water pixel keeps (`fsWaterMask`), run over the uniform the engine writes of a camera: in an
// orthographic view every pixel looks the same way, and its distance is its depth along the view.
import test from 'node:test'
import assert from 'node:assert/strict'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { waterMaskShader } from './kit.fixture.ts'
import { waterCamera, waterWords } from './waterCamera.fixture.ts'

const SIZE = [640, 360] as const
const OFF = [0, 0, 0, 0]

/** The share kept at (`x`, `y`) of still water at height zero, 45° under the camera, by the cullings `ranges`. */
function shareAt(x: number, y: number, flat: boolean, ranges: object) {
  const { water } = waterWords(waterCamera(45, SIZE, flat), SIZE, 1)
  // The device depth of the water under the pixel: that of height zero along its ray, found by halving.
  const clip = [(2 * x) / SIZE[0] - 1, 1 - (2 * y) / SIZE[1]],
    heightAt = (z: number) => {
      const [, height, , w] = solve([...clip, z, 1])
      return height! / w!
    }
  let [low, high] = [0, 1]
  for (let k = 0; k < 60; k++) {
    const z = (low + high) / 2
    if (heightAt(z) < 0) low = z
    else high = z
  }
  const depth = {},
    sceneLinear = {},
    { fsWaterMask } = shaderRun<{ fsWaterMask: (position: number[]) => number }>(
      waterMaskShader(),
      ['fsWaterMask'],
      {
        water: {
          ...water,
          distanceRange: OFF,
          fresnelRange: OFF,
          depthRange: OFF,
          filters: [0, 0, 0, 0],
          ...ranges,
        },
        ...{ waterDepthTexture: depth, opaqueDepth: {}, sceneLinear },
        dpdxFine: () => [1, 0, 0],
        dpdyFine: () => [0, 0, 1],
        textureLoad: (of: object) => (of === depth ? low : of === sceneLinear ? OFF : 0),
      },
    )
  const packed = fsWaterMask([x, y, 0, 1]) as unknown as number
  return (packed * 255 - 128) / 127
}

/** The point `clip` comes from by the view-projection, homogeneous. */
function solve(clip: readonly number[]) {
  const inverse = invertMatrix4(new Float64Array(16), viewProj)
  return [0, 1, 2, 3].map((row) =>
    clip.reduce((sum, value, i) => sum + value * inverse[i * 4 + row]!, 0),
  )
}

const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1)
  return t * t * (3 - 2 * t)
}

for (const flat of [true, false])
  test(`the refraction fades by the water's distance and slant, ${flat ? 'orthographic' : 'perspective'}`, () => {
    for (const [x, y] of [
      [320, 180],
      [40, 60],
      [600, 330],
    ] as const) {
      // The pixel's ray in the view, a slope of the view's axis, and what it makes of the fall of four metres.
      const slope = Math.tan((25 * Math.PI) / 180),
        [right, up] = [((2 * x - 640) / 360) * slope, (1 - (2 * y) / 360) * slope]
      const long = flat ? 1 : Math.hypot(1, right, up),
        cosine = flat ? Math.SQRT1_2 : ((1 - up) * Math.SQRT1_2) / long
      // Orthographic: the depth from the near plane, a tenth of a metre ahead of the camera.
      const distance = flat
        ? (4 + (1 - y / 180) * 2 * Math.SQRT1_2) / Math.SQRT1_2 - 0.1
        : 4 / cosine
      const near = [distance - 1, distance + 2, 1, 0]
      const kept = shareAt(x, y, flat, { distanceRange: near })
      assert.ok(
        Math.abs(kept - (1 - smooth(near[0]!, near[1]!, distance))) < 1e-3,
        `${kept} by distance`,
      )
      const reflectance = 0.04 + 0.96 * (1 - cosine) ** 5,
        slant = [reflectance * 0.9, reflectance * 1.2, 1, 0]
      const left = shareAt(x, y, flat, { fresnelRange: slant })
      assert.ok(
        Math.abs(left - (1 - smooth(slant[0]!, slant[1]!, reflectance))) < 1e-3,
        `${left} by slant`,
      )
    }
  })
