// The session the displacement's tests draw: the pass slots' lit quad (`litSession`), its scene
// holding a displaced surface where asked — the material table's count of them, which every reader
// of the tessellation reads (`displacementWanted`); none of the quad's clusters wears it, so the
// instance made for it has nothing to dice —, at capacities a fake device holds, and the
// tessellation's buffers it holds alive.
import { litSession } from '../../frame/slots/passSlot.fixture.ts'
import type { EngineContext } from '../../session/engine/types.ts'

/** The buffers of the tessellation, the instance's and its stand-ins', by the start of their label. */
const TESSELLATION = 'Trillion3D tessellation'

/** The capacities the settings name: a few patches, so a fake device's buffers stay small. */
const SMALL = { tessellationMaxCandidatePatches: 1024, tessellationMaxVisiblePatches: 1024 }

/** The lit quad's session, `displaced` whether its scene holds a displaced surface, `context` over
 *  its own (a world's word on the module); `displace` makes it hold one later. */
export function displacedSession(displaced: boolean, context: Partial<EngineContext> = {}) {
  const session = litSession({ ...SMALL, ...context } as Partial<EngineContext>)
  const { rt, gpu } = session
  const displace = () => void (rt.vis.materialTable.displaced.count = 1)
  if (displaced) displace()
  const alive = (buffer: { label?: string }) =>
    !!buffer.label?.startsWith(TESSELLATION) && !gpu.destroyed.includes(buffer)
  return {
    session,
    displace,
    /** The instance the drawn view's raster holds: none while the image tessellates nothing. */
    held: () => rt.vis.gpuRaster?.tessellation,
    /** The tessellation's buffers made and not destroyed. */
    live: () => gpu.buffers.filter(alive).length,
  }
}
