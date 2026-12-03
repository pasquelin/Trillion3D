/**
 * The hair strands' door to the ambient occlusion: the sky's occlusion of the strands
 * (`encodeHairSkyAo`) and its give-back at the occlusion's stop or a view's park
 * (`releaseHairSkyAo`), which the ambient occlusion's code alone calls and its family alone holds
 * (`scripts/build/not-in-renderer.ts`), so the renderer, which reads the strands through
 * `../engine.ts`, never holds it. The part's file stands at the module's root (`../skyAoPass.ts`)
 * until the tree move joins it to this folder (`check:module-borders`).
 */
export { encodeHairSkyAo, releaseHairSkyAo } from '../skyAoPass.ts'
