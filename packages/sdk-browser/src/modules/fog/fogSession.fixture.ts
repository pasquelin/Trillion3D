// A session of the lit quad (`frame/slots/passSlot.fixture.ts`, `litSession`) whose scene holds a
// store of fog spheres — one volume in front of the camera where asked, none else — and, where
// given, a height fog, and what the fog's code made of it. For the fog's pass slot tests
// (`fogArrival.test.ts`, `fogRelease.test.ts`, `fogModule.test.ts`).
import { createSceneFogSphereStore } from '../../../../sdk-core/src/scene/fogSphere/store.ts'
import type { SceneEnvironment } from '../../../../sdk-core/src/scene/core/environment.ts'
import { draw, litSession } from '../../frame/slots/passSlot.fixture.ts'
import { LIGHT_BUFFER_AT } from '../../frame/backend/state/lightBufferLayout.ts'
import { FOG_SPHERE_SLOT } from '../../lighting/fog/localLayout.ts'
import { HEIGHT_FOG_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { FakeBuffer } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { at, later } from './fogSphereView.fixture.ts'

/** The label of the buffer of the local volumes' lists over each tile (`useFogSphereTiles`), written
 *  here: an export of the renderer's that a fixture alone reads is dead (`check:unused`). */
const TILES = 'Trillion3D fog local volumes tiles'

/** Whether a buffer or texture the device made is one the fog's code holds for the session, by
 *  its label (`Trillion3D fog …`): the volume's frame, grid, static and traced terms, voxelisation,
 *  the sun's light pattern, the local volumes' lists; not the renderer's — the fog's cubemap and
 *  the stand-ins the programs bind in the fog's place —, nor what the code makes once on the device
 *  (the sun's function's stand-in and block of zeros). */
const heldLabel = (label: string | undefined) =>
  !!label &&
  label.startsWith('Trillion3D fog') &&
  !/cubemap|no volume|no local volumes|stand-in|not drawn/.test(label)

/** The session — `context` over its own (a world's word on the module, the fog's settings), the
 *  scene's environment holding the height fog `fog` where given —, its scene's store holding a
 *  volume where `volume`; `add` adds one. */
export function fogSession(
  volume = true,
  context: Partial<EngineContext> = {},
  fog?: SceneEnvironment['fog'],
) {
  const volumes = createSceneFogSphereStore()
  const session = litSession({ ...context, sceneFogSphere: volumes })
  if (fog) session.rt.context.sceneLights!.setEnvironment({ exposure: 1, fog })
  const add = () => void volumes.add({ id: 'a', matrix: at(0, 2, -12) })
  if (volume) add()
  const { gpu } = session
  return {
    session,
    add,
    /** The local volumes the view's last image published (`FogSphereGpu.plan`): none before the
     *  fog's code made the view's state, which only it makes. */
    published: () => session.rt.gpu.fogSphere?.plan.count,
    /** The buffers of the lists the device made and has not destroyed. */
    liveTiles: () =>
      gpu.buffers.filter((buffer) => buffer.label === TILES && !gpu.destroyed.includes(buffer))
        .length,
    /** The buffers and textures of the fog's code the device made and has not destroyed. */
    held: () =>
      [...gpu.buffers, ...gpu.textures].filter(
        (made) => heldLabel(made.label) && !gpu.destroyed.includes(made),
      ).length,
    /** How many local volumes the light buffer's block holds (`FOG_SPHERE_SLOT.header`'s count),
     *  what the fog-laying programs walk; none before a buffer is made. */
    inBlock: () => {
      const buffer = session.rt.lights.buffer as unknown as FakeBuffer | undefined
      if (!buffer) return 0
      const offset =
        buffer.data.byteOffset + LIGHT_BUFFER_AT.fogSphere + FOG_SPHERE_SLOT.header * 16
      return new Float32Array(buffer.data.buffer, offset, 1)[0]
    },
    /** The height fog's passes the device recorded (`HEIGHT_FOG_PASS`). */
    heightFog: () => session.passes(HEIGHT_FOG_PASS),
  }
}

/** Images of `fog`'s session drawn, apart enough for what the frame asked off it to land, until
 *  `done` or fifty of them: whether `done` holds. */
export async function drawnUntil(fog: ReturnType<typeof fogSession>, done: () => boolean) {
  for (let image = 0; image < 50 && !done(); image++) {
    await draw(fog.session.backend, 1)
    await later()
  }
  return done()
}
