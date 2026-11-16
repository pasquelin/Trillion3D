// What the tests of the translucent layers under a view of the lit image share (`litView.test.ts`,
// `transmission/transmitView.test.ts`, `../modules/water/waterLitView.test.ts`): the key of the programs they run, the
// flags of the layers, a fragment and its surface, and stand-ins that record what a shader reads.
import { FLAG_LIT } from '../visibility/types.ts'
import {
  MODEL_SHIFT,
  SURFACE_MODEL,
  TRANSLUCENCY_LIGHTING_FLAG_LOW,
} from '../materials/surface/surfaceModelWord.ts'

/** The key of the programs run: no lobe, the default light group alone. */
export const VIEW_KEY = { lobeless: true, channelless: true }

/** A lit layer of the forward mode; one lit by the translucent light volume, which walks no declared light; a shadow catcher. */
export const FORWARD = FLAG_LIT
export const VOLUME_LIT = (FLAG_LIT | (1 << TRANSLUCENCY_LIGHTING_FLAG_LOW)) >>> 0
export const CATCHER = (FLAG_LIT | (SURFACE_MODEL.shadow << MODEL_SHIFT)) >>> 0

/** A fragment, and the surface its layer reads: a coloured dielectric, or a metal of `metal`, that emits. */
export const fragment = (flags = FORWARD) => ({
  view: [1, 2, 3],
  position: [10, 20, 0.5, 1],
  ids: [0, flags, 0, 0],
  bary: [0.2, 0.3, 0.5],
})
export const surface = (metal = 0) => ({
  rgb: [0.6, 0.2, 0.1],
  alpha: 0.4,
  N: [0, 0, 1],
  rough: 0.3,
  metal,
  ao: 0.9,
  emissive: [0.5, 0.5, 0.5],
  request: 7,
  subsurface: [0, 0, 0],
  geometric: [0, 0, 1],
  curvature: 0,
})
/** The lighting view's grey, the indirect diffuse view's, and black. */
export const GREY = [0.3, 0.3, 0.3]
export const DIFFUSE_GREY = [0.18, 0.18, 0.18]
export const NONE = [0, 0, 0]

type Fn = (...args: never[]) => unknown
/** Stand-ins that record each call's arguments under their name. */
export function watcher() {
  const calls: Record<string, unknown[][]> = {}
  const watched =
    (name: string, result: (...args: never[]) => unknown): Fn =>
    (...args: never[]) => {
      ;(calls[name] ??= []).push(args)
      return result(...args)
    }
  const count = (name: string) => calls[name]?.length ?? 0
  return { calls, watched, count }
}
/** The sum of colours, the stand-in of the lit sum (`litSurface`): its lights, bounce, environment, reflection and emission. */
export const sum = (...parts: number[][]) =>
  parts.reduce((a, b) => a.map((x, i) => x + b[i]), [0, 0, 0])
/** The stand-in of the pre-exposure: twice the light. */
export const exposed = (rgb: number[]) => rgb.map((x) => 2 * x)
