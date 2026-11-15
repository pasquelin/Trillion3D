/**
 * The hair strands' door to the ambient occlusion: the sky's occlusion of the strands
 * (`encodeHairSkyAo`), which the ambient occlusion's passes alone draw and its family alone holds
 * (`scripts/build/not-in-renderer.ts`), so the renderer, which reads the strands through
 * `../engine.ts`, never holds it. The part's file stands at the module's root (`../skyAoPass.ts`)
 * until the tree move joins it to this folder (`check:module-borders`).
 */
export { encodeHairSkyAo } from '../skyAoPass.ts'
