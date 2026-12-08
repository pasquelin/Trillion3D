// The screen reflections cast no ray into the surface they leave (#1679). A glossy pixel draws its rays' directions from the
// visible normals of its lobe (`visibleGgxHalf`): seen at a grazing angle — a polished floor far ahead of the eye —, a half vector
// tilted toward the eye reflects the eye's direction under the floor. Marched, such a ray meets the floor it left at its first
// steps and reads the floor's own colour in the last image: the floor's reflection, fed back into itself image after image,
// which a world that always stood there reaches by another way (the screen traces' ghost proof's floor under the block,
// `tests/gpu/ghost/screen-trace.gpu.ts`, its page regime apart past the forgetting). Every ray a pixel marches leaves its
// surface: `dot(L, N) > 0`.
//
// Mutant, red: the direction marched as drawn (`reflectionsWgsl.ts`, `ssAboveSurface` returning `L`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { screenReflectionsWgsl } from './reflectionsWgsl.ts'

type V = number[]

const FLOOR_N = [0, 1, 0]
/** WGSL's `reverseBits` of a 32-bit word, which the run's built-ins do not hold. */
const reverseBits = (word: number) => {
  let out = 0
  for (let bit = 0; bit < 32; bit++) out = (out << 1) | ((word >>> bit) & 1)
  return out >>> 0
}
const normalized = (v: V) => {
  const l = Math.hypot(...v)
  return v.map((c) => c / l)
}

/** The directions the reflections of the quality `code` (`denoised` for the denoiser's single glossy ray) march for pixels of a floor
 *  of `roughness` seen at the grazing angle whose camera vector is `toward`, over a few pixels and images. */
function marched(code: number, denoised: boolean, roughness: number, toward: V) {
  const dirs: V[] = []
  let frame = 0
  const { screenReflectionAt } = shaderRun<{ screenReflectionAt: (pixel: V) => V }>(
    screenReflectionsWgsl(code, denoised),
    ['screenReflectionAt'],
    {
      ssView: {
        reflection: [1, 1, 0, 1],
        get frame() {
          return [frame % 8, 0, frame, code]
        },
        camera: [0, 0, 0, 1],
      },
      ssSurfaceAt: () => ({ N: FLOOR_N, roughness, flags: 0, valid: true }),
      hizOpaqueDepth: () => 0.5,
      ssFarDepth: () => false,
      ssSceneDepth: () => 10,
      ssScreenOfPixel: (at: V) => at,
      ssWorldAt: () => [0, -1, -10],
      ssCameraVector: () => normalized(toward),
      ssRayFromWorld: (_origin: V, dir: V) => (dirs.push(dir), {}),
      ssCast: () => ({ hit: [0, 0, 0], level: 0, found: false, uncertain: false }),
      ssHitSquaredDistance: () => 1,
      reverseBits,
    },
  )
  for (frame = 0; frame < 8; frame++)
    for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) screenReflectionAt([x, y])
  return dirs
}

test('a glossy floor seen at a grazing angle marches no ray into itself, at every quality that draws its rays from the lobe', () => {
  // The eye's direction down to the floor at about three degrees.
  const toward = [0, -0.05, -1]
  for (const [code, denoised] of [
    [3, false],
    [4, false],
    [2, true],
  ] as const) {
    const dirs = marched(code, denoised, 0.5, toward)
    assert.ok(dirs.length > 0, `quality ${code}: rays marched`)
    const under = dirs.filter(
      (dir) => dir[0]! * FLOOR_N[0]! + dir[1]! * FLOOR_N[1]! + dir[2]! * FLOOR_N[2]! <= 0,
    )
    assert.equal(
      under.length,
      0,
      `quality ${code}${denoised ? ' (denoised)' : ''}: ${under.length} of ${dirs.length} rays under the floor`,
    )
  }
})
