// The cases of the proof of water before the sky (`water-before-sky.gpu.ts`): what the sky module shows over the scene, and the water.
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import type { Image } from '../world/appendProof.ts'

/** The camera of #1819: out of the water, its horizon in the image. */
export const LOOK = { eye: [0, 4, 16], at: [0, 1, 0] }

/** The canvas, and the pixels read: a patch the water covers, a patch of the sky over the horizon (`[x, y, width, height]`, from the top). */
export const CANVAS: [number, number] = [640, 480]
export const PATCHES = { water: [240, 300, 160, 120], sky: [240, 10, 160, 60] } as const

/** The parts of the sky module each air shows, and the settings of the world. */
export const AIRS = {
  sky: { clouds: false, heightFog: false },
  // No wind: two views shown one after the other hold the same clouds.
  clouds: {
    clouds: {
      baseAltitudeKm: 1,
      thicknessKm: 4,
      coverageBias: 0.6,
      wind: [0, 0, 0, 0],
    },
    heightFog: false,
  },
  fog: { clouds: false, heightFog: { baseDensity: 0.02 } },
  scatteredFog: { clouds: false, heightFog: { baseDensity: 0.02, screenSpaceScattering: true } },
  scatteredFogOverPale: {
    clouds: false,
    heightFog: { baseDensity: 0.02, screenSpaceScattering: true },
  },
  marchedHaze: { clouds: false, heightFog: false },
  // Water over kilometres before the sun, which a wall hides: the haze of the air up to the horizon, and the light shafts that darken the fog.
  farShafts: { clouds: false, heightFog: { baseDensity: 0.002 } },
} as const

/** The sun of `farShafts`: low before the camera, on the right of the sky's patch; and the wall before it, over the horizon. */
export const FAR_SUN = { intensity: 4, rotation: [-12, -105, 0] as [number, number, number] }
export const WALL = { size: 6, at: [7, 10, -10] } as const

/** The side of the water in metres: 20 km under `farShafts`. */
export const sideOf = (air: string) => (air === 'farShafts' ? 20000 : 20)

/** The background under the sky of `scatteredFogOverPale`, whose light the scattering takes; black under the others. */
export const PALE = '#c0d8ff'

/** The water: none, water that absorbs, the same under an opaque layer of 0.5, and water that neither absorbs, bends nor reflects. A last
 *  one, `upright`, is that clear water stood up before the sky over the horizon; `clearFogged`, the clear water with the fog laid behind it;
 *  `unshafted`, no water and a sun whose shafts darken nothing. */
export const WATERS = ['none', 'pure', 'layer', 'clear'] as const

/** The layer's colour: red, which neither the sky nor the water has. */
export const LAYER = [0.9, 0.02, 0.02] as const

/** The mean colour of a patch of `image`, 0 to 255: its rows are held from the bottom. */
export function meanOf({ body, w, h }: Image, [x, y, width, height]: readonly number[]) {
  const sum = [0, 0, 0]
  for (let j = 0; j < height!; j++)
    for (let i = 0; i < width!; i++)
      for (let c = 0; c < 3; c++) sum[c]! += body[((h - 1 - y! - j) * w + x! + i) * 4 + c]!
  return sum.map((value) => Math.round((value / (width! * height!)) * 10) / 10)
}

/** How far two images are at most over their pixels and channels, and how many pixels are more than `same` apart. */
export function furthest(a: Image, b: Image, same: number) {
  let most = 0,
    pixels = 0
  for (let at = 0; at < a.body.length; at += 4) {
    let far = 0
    for (let c = 0; c < 3; c++) far = Math.max(far, Math.abs(a.body[at + c]! - b.body[at + c]!))
    most = Math.max(most, far)
    if (far > same) pixels++
  }
  return { most, pixels }
}

/** How far two colours are at most, over their channels. */
export const apart = (a: number[], b: number[]) =>
  maxOf(a.map((value, c) => Math.abs(value - b[c]!)))
