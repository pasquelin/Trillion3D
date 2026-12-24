// One pixel of the pass that says what a mirrored view's surfaces reflect (`environmentWgsl.ts`), run in JavaScript: what its tests share.
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { PLANAR_ENVIRONMENT_CODE, PLANAR_ENVIRONMENT_ENTRY } from './environmentWgsl.ts'

export const SKY = [0.4, 0.6, 1]
export const near = (a: number[], b: number[], what: string, most = 1e-6) =>
  a.forEach((c, i) => assert.ok(Math.abs(c - b[i]!) < most, `${what} ${i}: ${a} against ${b}`))

/** What the probes hold a ray to, by default. */
export const MAX_RAY = 10
const bitsOf = (value: number) => new Uint32Array(new Float32Array([value]).buffer)[0]!
/** A sky's luminance along a direction. */
export type Sky = (d: number[]) => number
export const EVEN: Sky = () => 1

/** What a pixel reflects, its two texels' numbers: its roughness, whether it wears a coat, the captures' light with the share they leave, and the
 *  irradiance the probes gathered (none: they gathered none) under `sky`, their rough light `probes` and the sky's `background`. */
export function answered({
  rough = 0,
  coated = false,
  captured = [0, 0, 0, 1],
  gathered,
  sky = EVEN,
  normal = [0, 1, 0],
  probes = [0.03, 0.02, 0.01],
  background = SKY,
  preExposure = 1,
}: {
  rough?: number
  coated?: boolean
  captured?: number[]
  gathered?: number
  sky?: Sky
  normal?: number[]
  probes?: number[]
  background?: number[]
  preExposure?: number
}) {
  const layers: number[][] = []
  const run = shaderRun<Record<typeof PLANAR_ENVIRONMENT_ENTRY, (id: number[]) => void>>(
    PLANAR_ENVIRONMENT_CODE,
    [PLANAR_ENVIRONMENT_ENTRY],
    {
      view: {
        preExposure: [preExposure, 0, 0, 0],
        viewProbes: [0, 0, 0, gathered === undefined ? 1 : 0],
      },
      reflectionView: {
        lobe: [0.4, 0.1, 0, 0],
        reach: [0, 0, 0.4, 0],
        light: [40, 0, 0, 0],
        taps: [0, 0, 0, bitsOf(MAX_RAY)],
      },
      indirectWords: { load: () => [1, 2, 0, 1] },
      unpackLight: (word: number) =>
        (word === 2 ? probes : [gathered!, gathered!, gathered!]).map((c) => c * preExposure),
      screenSpecularOcclusionOf: () => 1,
      skyLit: () => true,
      skyLightReflection: (d: number[]) => [sky(d), sky(d), sky(d)],
      reflectionMiss: () => background,
      reflectionViewport: () => [1, 1],
      surfaceFlagsAt: () => 0,
      surfaceReflects: () => true,
      surfaceDepthAt: () => 1,
      surfaceCoatedAt: () => coated,
      surfaceTopAt: () => [...normal, rough],
      surfaceNormalAt: () => [...normal, rough],
      surfacePointAt: () => [0, 0, 0],
      viewToEye: () => [0, 1, 0],
      cubeCapturesAt: () => ({ specular: captured }),
      planarOut: 0,
      textureStore: (_: number, __: number[], layer: number, texel: number[]) => {
        layers[layer] = [...texel]
      },
    },
  )
  run[PLANAR_ENVIRONMENT_ENTRY]([0, 0, 0])
  return { texel: layers[0]!, coatLeft: layers[1]![3]! }
}
export const reflected = (surface: Parameters<typeof answered>[0]) => answered(surface).texel
