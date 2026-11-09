import type { GraphBlend, GraphOutput } from './outputs.ts'

/** The outputs a decal reads (`../decalMaterial.ts`): what it lays over the surfaces it is
 *  projected on — their base colour, metalness, roughness and normal, the lit image's emission —
 *  and the opacity it lays them by. The surfaces' targets hold no specular and no occlusion of
 *  their own a decal could write: those outputs are refused, as the others are. */
export const DECAL_OUTPUTS = [
  'baseColor',
  'metallic',
  'roughness',
  'normal',
  'emissive',
  'opacity',
] as const satisfies readonly GraphOutput[]

/** Whether a decal laid over the surfaces by `blend` reads `name`: every output it lists, but the
 *  normal under `'alphaComposite'`, which never writes one (the reference's rule,
 *  `Material.cpp` `IsPropertyActive_Internal`, `MD_DeferredDecal`). */
export const decalOutputActive = (name: GraphOutput, blend: GraphBlend) =>
  (DECAL_OUTPUTS as readonly GraphOutput[]).includes(name) &&
  !(name === 'normal' && blend === 'alphaComposite')
