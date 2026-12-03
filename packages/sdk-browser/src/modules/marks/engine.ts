// The tyre marks' door: what the renderer reads of them while their code may be absent — their row
// of the pass slots (`MARKS_SLOT`), decided by the world's marks, the view and the module's word
// (`./wanted.ts`). Their code — the pass, its program, the nodes' copy on the GPU — is the `marks`
// family's (`./markCode.ts`), fetched by the first image that wants it.
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { marksWanted } from './wanted.ts'

/** The marks' row of the pass slots: laid at the `writtenSurfaces` point after the decals — the
 *  rubber over the road's paint —, before any pass reads the surfaces; a quiet view drawn again for
 *  them under the `tyreMarks` term while a node fades on the world's clock. It fills no resource of
 *  the lit program, owes no settling and publishes no metric of its own: an image drawn while its
 *  code is on its way is the image of a world whose vehicles laid no mark. */
export const MARKS_SLOT: PassSlot = {
  family: 'marks',
  points: ['writtenSurfaces'],
  term: 'tyreMarks',
  wanted: marksWanted,
}
