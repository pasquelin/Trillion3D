// The cases of the proof of water before the sky (`water-before-sky.gpu.ts`): what the sky module shows over the scene, and the water.

/** The camera of #1819: out of the water, its horizon in the image. */
export const LOOK = { eye: [0, 4, 16], at: [0, 1, 0] }

/** The canvas, and the pixels read: a patch the water covers, a patch of the sky over the horizon (`[x, y, width, height]`, from the top). */
export const CANVAS: [number, number] = [640, 480]
export const PATCHES = { water: [240, 300, 160, 120], sky: [240, 10, 160, 60] } as const

/** The parts of the sky module each air shows, and the settings of the world. */
export const AIRS = {
  sky: { clouds: false, heightFog: false },
  clouds: { clouds: { baseAltitudeKm: 1, thicknessKm: 4, coverageBias: 0.6 }, heightFog: false },
  fog: { clouds: false, heightFog: { baseDensity: 0.02 } },
  scatteredFog: { clouds: false, heightFog: { baseDensity: 0.02, screenSpaceScattering: true } },
  marchedHaze: { clouds: false, heightFog: false },
} as const

/** The water: none, water that absorbs, the same under an opaque layer of 0.5, and water that neither absorbs, bends nor reflects. A last
 *  one, `upright`, is that clear water stood up before the sky over the horizon. */
export const WATERS = ['none', 'pure', 'layer', 'clear'] as const

/** The layer's colour: red, which neither the sky nor the water has. */
export const LAYER = [0.9, 0.02, 0.02] as const
