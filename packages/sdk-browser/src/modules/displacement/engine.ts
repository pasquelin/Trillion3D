/**
 * The displacement's door to the renderer: what a frame reads of the tessellation of the displaced
 * surfaces while its code may be absent — its row of the pass slots (`DISPLACEMENT_SLOT`) and its
 * rule (`displacementWanted`: the module's word, the setting and the material table), whether the
 * session tessellates what its scene displaces (`displacementOn`), whether the code arrived
 * (`tessellationArrived`), the follow of a raster's instance and the programs the code lends as it
 * loads (`followTessellation`, `tessellationPrograms`, `tessellationShadowPrograms`) — and the types
 * of what a raster holds of it. Its code — the instance, its programs, resources, losses and
 * kernels, the patterns' table, and what the module's stop gives back — is the `displacement`
 * family's (`./displacementCode.ts`), fetched by the first image of a session that may tessellate;
 * the shadow maps reach their chain through `shadows/engine.ts`. The read side every image binds or reads
 * whatever the tessellation does — whether an image tessellates and its input, the uniform's layout,
 * the bindings, the displaced shading variants — is the visibility's (`visibility/tessellation/`).
 * Tests read the rest through the kit (`./kit.fixture.ts`).
 */
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { displacementWanted } from './wanted.ts'

export type { Tessellation } from './tessellation.ts'
export type { TessellationResources } from './resources.ts'
export { displacementOn, displacementWanted } from './wanted.ts'
export {
  followTessellation,
  tessellationArrived,
  tessellationPrograms,
  tessellationShadowPrograms,
} from './lent.ts'

/** The displacement's row of the pass slots: wanted where the session may tessellate
 *  (`displacementWanted`: the module's word, the setting and the material table read,
 *  allocation-free — a SUPERSET of what the code draws), none while the module is off. It stands
 *  at no point: the raster's binning and dicing and the shadow maps' render run the instance the
 *  code lends (`followTessellation`, `shadows/engine.ts`). No lit resource, switch, history nor
 *  metric: while the code is absent the image tessellates nothing, the displaced surfaces drawn
 *  flat — the image of `tessellation` off. */
export const DISPLACEMENT_SLOT: PassSlot = {
  family: 'displacement',
  points: [],
  wanted: displacementWanted,
}
