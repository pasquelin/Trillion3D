// The shadow the hair strands cast on the surfaces, as the shadow maps' projection calls it inside
// its own run (`modules/shadows/pagedShadow/frame/pagedShadowProject.ts`): lent by the `hair` family's code as it
// loads (`./hairCode.ts`), none before. Read side, always loaded: while the code is absent no view
// holds strands (`gpu.hair`, which only the code makes), so the projection lays none either way.
import type { encodeHairSurfaceShadow } from './surfaceShadowPass.ts'

type HairSurfaceShadow = typeof encodeHairSurfaceShadow

/** What the code lent, none before it arrived. */
let lent: HairSurfaceShadow | undefined

/** Lends the code's pass (`encodeHairSurfaceShadow`): told once, by the code as its family loads
 *  it. */
export const lendHairSurfaceShadow = (pass: HairSurfaceShadow) => void (lent = pass)

/** The strands' shadow over the surfaces for the classic shadows' lights `lightIds`
 *  (`encodeHairSurfaceShadow`): none while the code is absent. */
export const hairSurfaceShadow: HairSurfaceShadow = (rt, device, steps, cam, lightIds, normals) =>
  lent?.(rt, device, steps, cam, lightIds, normals)
