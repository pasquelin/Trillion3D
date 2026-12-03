// The decals' door: what the renderer reads of them while their code may be absent — their row of
// the pass slots (`DECALS_SLOT`), decided by the scene's decals, the view and the module's word
// (`./wanted.ts`). Their code — the passes, their programs, uniforms and per-view records — is the
// `decals` family's (`./decalCode.ts`), fetched by the first image that wants it.
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { decalsWanted } from './wanted.ts'

/** The decals' row of the pass slots: laid at the `writtenSurfaces` point, before any pass reads
 *  the surfaces, their emissions added at the `overLitImage` point, ahead of a traced image by the
 *  table's order; a quiet view drawn again for them under the `decals` term (`decalsWaiting`). It
 *  fills no resource of the lit program, owes no settling and publishes no metric: an image drawn
 *  while its code is on its way is the image of a scene that holds no decal. */
export const DECALS_SLOT: PassSlot = {
  family: 'decals',
  points: ['writtenSurfaces', 'overLitImage'],
  term: 'decals',
  wanted: decalsWanted,
}
