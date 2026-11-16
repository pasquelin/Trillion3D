// A session of the lit quad under the sun (`litSession`) whose scene holds, unless left out, one
// planar reflection: a floor mirror a metre below the camera the slots' tests draw from, which
// faces it and whose box meets its frustum, so its mirrored view is drawn at each image. Opened with
// `context` over its own (a world's word on the module), not yet prepared — how many mirrored views
// its runtime holds, what they hold on its device, the images its prefilter drew, and the wait for
// what a stop retired. For the planar reflections' pass slot's and module's tests.
import { createScenePlanarReflectionStore } from '../../../../sdk-core/src/scene/planarReflection/store.ts'
import { litSession, turn } from '../../frame/slots/passSlot.fixture.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import type { EngineContext } from '../../session/engine/types.ts'

/** The mirror the scene holds: the plane y = -1, facing up, under the camera at y = 0. */
export const FLOOR_MIRROR = {
  id: 'floor',
  matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1],
}

/** Whether a resource the device made is one a planar reflection holds, by its label: its image
 *  and the blocks of its prefilter and composite. */
const heldLabel = (label: string | undefined) =>
  !!label && label.startsWith('Trillion3D planar reflection')

/** The session of the lit quad holding the floor mirror (none where `mirror` is false), opened with
 *  `context` over its own, not prepared. */
export function planarSession(mirror = true, context: Partial<EngineContext> = {}) {
  const store = createScenePlanarReflectionStore()
  if (mirror) store.add(FLOOR_MIRROR)
  const session = litSession({ scenePlanarReflection: store, ...context })
  const { rt, gpu } = session
  return {
    ...session,
    store,
    /** The mirrored views the runtime holds among its persistent ones. */
    views: () =>
      rt.views.persistent.filter((view) => view.role === VIEW_ROLE.planarReflection).length,
    /** The planar reflections' buffers and textures the device made and has not destroyed. */
    alive: () =>
      [...gpu.buffers, ...gpu.textures].filter(
        (resource) => heldLabel(resource.label) && !gpu.destroyed.includes(resource),
      ).length,
    /** The reflection images prefiltered so far: one a mirrored view's lit image handed over. */
    prefiltered: () => session.passes('planar reflection prefilter'),
    /** The views a stop gave up let go once the device answered them, and what they retired
     *  destroyed (`destroyAllRetired`), as a frame after them would. */
    async givenBack() {
      for (let waited = 0; waited < 50; waited++) await turn()
      if (rt.gpu.device) destroyAllRetired(rt.gpu.device)
    },
  }
}
