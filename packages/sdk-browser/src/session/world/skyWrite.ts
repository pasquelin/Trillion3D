import type { MeasuredWorld } from '../explorer.ts'
import type { WorldSky } from './worldModules.ts'

/**
 * The sky module's parts as a session draws them (`Engine.applySky`), and their one way in: handed
 * to a new session, and again only once the module resolved other parts. A light written leaves
 * them: the air, the clouds and the sky light's capture read the lights of the session's store at
 * each frame, so a lamp or the sun written re-makes nothing of the sky's parts.
 */
export function createWorldSky(sky: () => WorldSky) {
  let given: WorldSky['resolved'],
    to: Pick<MeasuredWorld, 'applySky'> | null = null
  return {
    /** Hands the parts to `session` when it is not the one they were handed to, or they changed. */
    write(session: Pick<MeasuredWorld, 'applySky'>) {
      const { resolved } = sky()
      if (session === to && resolved === given) return
      to = session
      given = resolved
      session.applySky(resolved)
    },
  }
}
