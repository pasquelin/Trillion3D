// Shared surface, material runner and hemisphere integral of the path tracer's BSDF tests.
import { GLASS_ENERGY_SIZE } from '../../../../sdk-core/src/lighting/glassEnergy.ts'
import { shadingEnergyWords } from '../../../../sdk-core/src/lighting/shadingEnergy.ts'
import { sheenLtcHalves, SHEEN_LTC_SIZE } from '../../../../sdk-core/src/lighting/sheenLtc.ts'
import { fromHalf } from '../../../../math/src/float/half.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { PT_MATERIAL_WGSL } from './materialWgsl.ts'

export type Vec3 = [number, number, number]
export interface Surface {
  position: Vec3
  geoNormal: Vec3
  normal: Vec3
  vertexNormal: Vec3
  diffuse: Vec3
  f0: Vec3
  roughness: number
  emission: Vec3
  hitT: number
  fuzzColor: Vec3
  fuzz: number
  transmit: Vec3
  ior: number
  glass: boolean
  thin: boolean
  tint: Vec3
  front: boolean
  selection: number
}
export interface Bsdf {
  diffuseProb: number
  specProb: number
}
export interface Sample {
  direction: Vec3
  weight: Vec3
  pdf: number
  scatter: number
}
const halves = sheenLtcHalves()
const sheen = Array.from({ length: SHEEN_LTC_SIZE ** 2 }, (_, i) => [
  (halves[4 * i] | (halves[4 * i + 1] << 16)) >>> 0,
  (halves[4 * i + 2] | (halves[4 * i + 3] << 16)) >>> 0,
])
export const material = () =>
  shaderRun<{
    ptPrepareBsdf: (s: Surface, v: Vec3) => Bsdf
    ptEvalMaterial: (
      s: Surface,
      b: Bsdf,
      l: Vec3,
      scale: [number, number],
    ) => { weight: Vec3; pdf: number }
    ptSampleMaterial: (s: Surface, b: Bsdf, e: Vec3) => Sample
  }>(PT_MATERIAL_WGSL, ['ptPrepareBsdf', 'ptEvalMaterial', 'ptSampleMaterial'], {
    directLights: {
      energy: shadingEnergyWords(),
      sheen,
      glass: new Uint32Array(GLASS_ENERGY_SIZE ** 3).fill(0xffffffff),
    },
    unpack2x16float: (w: number) => [fromHalf(w & 0xffff), fromHalf(w >>> 16)],
    unpack2x16unorm: (w: number) => [(w & 0xffff) / 65535, (w >>> 16) / 65535],
  })

export const surface = (diffuse: number, f0: number, roughness: number): Surface => ({
  position: [0, 0, 0],
  geoNormal: [0, 0, 1],
  normal: [0, 0, 1],
  vertexNormal: [0, 0, 1],
  diffuse: [diffuse, diffuse, diffuse],
  f0: [f0, f0, f0],
  roughness,
  emission: [0, 0, 0],
  hitT: 1,
  fuzzColor: [0, 0, 0],
  fuzz: 0,
  transmit: [0, 0, 0],
  ior: 1.5,
  glass: false,
  thin: false,
  tint: [1, 1, 1],
  front: true,
  selection: 1,
})

/** The integral over the upper hemisphere of `f(direction)`, by midpoints of the cosine-uniform grid of `n` by `n`. */
export function hemisphere(f: (l: Vec3) => number, n = 96) {
  let sum = 0
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const z = (i + 0.5) / n
      const phi = (2 * Math.PI * (j + 0.5)) / n
      const r = Math.sqrt(1 - z * z)
      // the grid is uniform in z (= cos θ): a solid angle of 2π / n² per cell
      sum += f([r * Math.cos(phi), r * Math.sin(phi), z]) * ((2 * Math.PI) / (n * n))
    }
  return sum
}
