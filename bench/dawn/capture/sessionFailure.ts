import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'

/** Why the world's session failed, once no session has opened for `SESSION_FAILED_MS` with an error held; else null. An
 *  optional family's refusal leaves an error on a world whose session opens: it ends nothing. */
export function sessionFailure(world: World, held: { since?: number }) {
  const { error, sessions } = world.diagnostic as unknown as {
    error?: { code?: string; message?: string } | null
    sessions: number
  }
  if (!error || sessions > 0) return ((held.since = undefined), null)
  held.since ??= performance.now()
  return performance.now() - held.since > SESSION_FAILED_MS
    ? `${error.code ?? ''} ${error.message ?? ''}`
    : null
}
const SESSION_FAILED_MS = 15000
