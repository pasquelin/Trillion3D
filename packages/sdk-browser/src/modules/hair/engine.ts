/**
 * The hair strands' door to the renderer: what a frame reads of them while their code may be absent
 * — their row of the pass slots (`HAIR_SLOT`), the shadow they cast on the surfaces as the shadow
 * maps' projection calls it (`hairSurfaceShadow`, lent by their code as it loads), whether an image
 * may draw them (`hairWanted`, which the material graph rebuild also reads) — and the type
 * of what a frame holds of them. Their code — their passes, lighting, composition, debug views and
 * what they give back — is the `hair` family's (`./hairCode.ts`), fetched by the first image that may
 * draw strands. The other passes read a drawn view of the strands through `view/engine.ts` and its
 * words through `visibility/engine.ts`, a session reads their file through `file/engine.ts`, the
 * ambient occlusion its pass over them through `skyAo/engine.ts` and every instrument the debug
 * lines through `debugLines/engine.ts`, and the core the module's word on a world's images through
 * `world/engine.ts`: none of them reaches the files behind this door's code
 * (`check:module-borders`).
 */
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { hairWanted } from './wanted.ts'

export type { HairFrameState } from './frameState.ts'
export { hairSurfaceShadow } from './surfaceShadowLent.ts'
export { hairWanted }

/** The hair strands' row of the pass slots: their visibility once the tone table is baked
 *  (`afterToneTable`), their light once the sky lit by rays is added (`afterSkyTraced`), laid on
 *  the image before or after the translucent layers (`beforeLayers`, `afterLayers`), their debug views
 *  over the composed image, under the sampled lighting's and the subsurface scattering's
 *  (`overImage`, by the table's order); wanted where the hair module runs, the session's cache
 *  carries strands and the strands are on (`hairWanted`), a SUPERSET of what the code draws,
 *  writes, reads or asks — its every pass and shadow reads the view's strands, which only its
 *  visibility makes, under the same rule, and it asks the temporal pass's patch of their velocity
 *  under it too (`ask`). A quiet view is drawn again while a debug view shows them (`hairDebug`, the code's
 *  `drawsAgain`). No lit resource, switch, history nor metric: while the code is absent the image
 *  is drawn as one whose strands' file is still read — no strand drawn, shadowed nor laid. */
export const HAIR_SLOT: PassSlot = {
  family: 'hair',
  points: ['afterToneTable', 'afterSkyTraced', 'beforeLayers', 'afterLayers', 'overImage'],
  wanted: hairWanted,
  term: 'hairDebug',
}
