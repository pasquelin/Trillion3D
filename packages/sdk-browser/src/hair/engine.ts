/**
 * The hair strands' door to the renderer: what a frame calls of them — their passes over a view's
 * surfaces (`encodeHairStrands`) and their lighting and composition (`encodeHairLighting`,
 * `composeHairStrands`), their shadow over the surfaces the shadow maps project
 * (`encodeHairSurfaceShadow`), their debug view (`encodeHairDebug`, `hairDebugShown`), what a view
 * parked and a session closed give back (`disposeHairView`, `disposeHairStrands`) — and the type of
 * what a frame holds of them. The other passes read a drawn view of the strands through
 * `view/engine.ts` and its words through `visibility/engine.ts`, a session reads their file through
 * `file/engine.ts`, the ambient occlusion its pass over them through `skyAo/engine.ts` and every
 * instrument the debug lines through `debugLines/engine.ts`: none of them reaches the files behind
 * this door, which reach theirs (`check:module-borders`).
 */
export {
  disposeHairStrands,
  disposeHairView,
  encodeHairStrands,
  type HairFrameState,
} from './frame.ts'
export { encodeHairDebug, hairDebugShown } from './debugView.ts'
export { composeHairStrands, encodeHairLighting } from './lighting.ts'
export { encodeHairSurfaceShadow } from './surfaceShadowPass.ts'
