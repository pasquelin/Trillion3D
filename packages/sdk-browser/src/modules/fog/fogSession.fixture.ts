// A session of the lit quad (`frame/slots/passSlot.fixture.ts`, `litSession`) whose scene holds a
// store of local fog volumes — one volume in front of the camera where asked, none else —, and what
// the fog's code made of it. For the fog's pass slot tests (`fogArrival.test.ts`,
// `fogRelease.test.ts`).
import { createSceneLocalFogStore } from '../../../../sdk-core/src/scene/localFog/store.ts'
import { litSession } from '../../frame/slots/passSlot.fixture.ts'
import { at } from './localFogView.fixture.ts'

/** The label of the buffer of the local volumes' lists over each tile (`useLocalFogTiles`). */
export const TILES = 'Trillion3D fog local volumes tiles'

/** The session, its scene's store holding a volume where `volume`; `add` adds one. */
export function fogSession(volume = true) {
  const volumes = createSceneLocalFogStore()
  const session = litSession({ sceneLocalFog: volumes })
  const add = () => void volumes.add({ id: 'a', matrix: at(0, 2, -12) })
  if (volume) add()
  return {
    session,
    add,
    /** The local volumes the view's last image published (`LocalFogGpu.plan`): none before the
     *  fog's code made the view's state, which only it makes. */
    published: () => session.rt.gpu.localFog?.plan.count,
    /** The buffers of the lists the device made and has not destroyed. */
    liveTiles: () =>
      session.gpu.buffers.filter(
        (buffer) => buffer.label === TILES && !session.gpu.destroyed.includes(buffer),
      ).length,
  }
}
