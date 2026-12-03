import { createDiagnosticChannel } from '../events/channel.ts'
import type { EngineDiagnostic } from '../events/types.ts'
import { presentationColorDiagnostic } from '../events/presentationDiagnostic.ts'
import { readAcrossReopens, sessionOf } from '../../session/world/session.ts'
import { RASTER_BACKGROUND } from '../../geometry/pages/raster.ts'
import { worldNoticeListeners } from './worldNotices.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'

/**
 * The `diagnostic` family: watching the engine work. A channel (`createDiagnosticChannel`) hands
 * each finding to its observers — among them every notice a world says of its scene
 * (`worldNotices.ts`) until the channel is closed; the audits are the session's own proofs.
 */
export const diagnostic = {
  /**
   * Opens a channel that tells its observers each thing the engine notices.
   * @param p - Whether it says a summary or everything.
   */
  createChannel(p: { detail?: 'summary' | 'full' } = {}) {
    const observers = createListeners<[d: EngineDiagnostic]>()
    const channel = createDiagnosticChannel((d) => observers.emit(d), {
      detail: p.detail === 'full' ? 'trace' : 'summary',
    })
    const unlisten = worldNoticeListeners.subscribe((notice) => channel.emit(notice))
    const close = channel.close.bind(channel)
    return Object.assign(channel, {
      close() {
        unlisten()
        close()
      },
      /**
       * Hands `fn` each thing the channel tells, a copy of its own: its `kind` (the step it
       * happened in), its `message` for a person to read and its `context`, the facts about it.
       * @param fn - Called with each one.
       */
      observe(
        fn: (d: { kind: string; message: string; context: Record<string, unknown> }) => void,
      ) {
        return observers.subscribe((d) => fn({ ...d, kind: d.phase }))
      },
    })
  },
  /**
   * The clear colour asked against the pixels the view shows (`presentationColorDiagnostic`),
   * read again from the next session should the world replace it meanwhile (`readAcrossReopens`).
   * @param world - The world to check.
   * @throws `WORLD_DISPOSED` once the world is disposed before the pixels are read.
   */
  async presentationColor(world: { scene: { background: unknown } }) {
    const background = world.scene.background as { getHex?: () => number } | null
    const clear = background?.getHex?.() ?? RASTER_BACKGROUND
    return readAcrossReopens(
      world,
      async (session) => {
        const { width, height } = session.canvas
        return presentationColorDiagnostic(await session.capture(), width, height, clear)
      },
      sessionOf,
    )
  },
  /**
   * Checks which see-through surfaces the occlusion test kept or dropped.
   * @param world - The world to check.
   */
  transparentOcclusion: (world: object) => sessionOf(world).transparentOcclusionAudit(),
}
