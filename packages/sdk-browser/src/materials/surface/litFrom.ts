import { wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { DEFAULT_LIT_FROM } from '../../../../sdk-core/src/world/constants/index.ts'
import { GRAPH_SHADING_MODELS } from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import { PIXEL_MODEL } from './pixelModel.ts'
import { MODEL_SHIFT, SURFACE_MODEL_MASK } from './surfaceModelWord.ts'

/** How the lights light a blended surface (`VisMaterial.litFrom`), as a code: each light
 *  read for the pixel, or the light read from the translucent light volume
 *  (`../../lighting/translucency/`) as a surface, as a medium, or as a medium with no direction.
 *  `lights`, 0, is how a transmissive material is imported; the default is the last. */
export const LIT_FROM_CODE = {
  lights: 0,
  volumeSurface: 1,
  volumeMedium: 2,
  volumeAmbient: 3,
} as const
/** Whether the lighting mode `mode` lights a layer as a medium, which reflects nothing: the two medium modes. The CPU's twin of
 *  `translucencyMedium`. */
export const lightsAsMedium = (mode: string | undefined) => {
  const code = litFromCode(mode)
  return (
    code === LIT_FROM_CODE.volumeMedium ||
    code === LIT_FROM_CODE.volumeAmbient
  )
}
/** The shading model numbers the translucent light volume lights (`volumeLightsShading`, `volumeLightsNumber`). */
const VOLUME_LIT_MODELS: readonly number[] = [
  GRAPH_SHADING_MODELS.defaultLit,
  PIXEL_MODEL.subsurface,
]
/** Whether the translucent light volume lights a surface of shading model `shadingModel` (`VisMaterial.shadingModel`): the default
 *  lit and the thin subsurface alone; a surface of another model is lit by nothing in a volume mode. */
export const volumeLightsShading = (shadingModel: number | undefined) =>
  shadingModel === undefined || VOLUME_LIT_MODELS.includes(shadingModel)
/** The WGSL twin of `volumeLightsShading` over a shading model number `model` (a `u32`). */
export const volumeLightsNumber = (model: string) =>
  `(${VOLUME_LIT_MODELS.map((id) => `${model}==${id}u`).join('||')})`
/** The model lane's seventh rank, held by the record alone — never a page row's or a surface flag, where it would read as the physical model:
 *  a blended surface of the standard model that nothing lights (`blendLightSource`: `none`, in a mode other than forward). The blend
 *  fragment reads it from its flags and lights the layer with nothing (`blendLightsOf`, `lightlessLane`). */
export const LIGHTLESS_MODEL = 7
/** Whether the model lane of item flags `flags` holds the lightless rank (`LIGHTLESS_MODEL`). */
export const lightlessLane = wgslFn(
  'lightlessLane',
  [],
  `fn lightlessLane(flags:u32)->bool{return ((flags>>${MODEL_SHIFT}u)&${SURFACE_MODEL_MASK}u)==${LIGHTLESS_MODEL}u;}`,
)

/** The code of a surface's lighting mode (`LIT_FROM_CODE`), the default's for none given; a mode
 *  that is none of them is refused. */
export const litFromCode = (mode: string | undefined) => {
  const code = (LIT_FROM_CODE as Record<string, number | undefined>)[
    mode ?? DEFAULT_LIT_FROM
  ]
  if (code === undefined) throw new Error(`SURFACE_MODEL: no litFrom mode '${mode}'`)
  return code
}
