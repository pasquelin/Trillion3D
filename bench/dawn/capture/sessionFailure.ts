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

/** Why the world's session did not open or ended, as the engine names it: its code, its message and the cause beneath it (a device destroyed is the effect, this the reason). */
export function worldFailure(world: object) {
  const error = (world as { error?: unknown }).error as
    | {
        code?: string
        message?: string
        details?: { cause?: unknown }
        cause?: unknown
        stack?: string
      }
    | null
    | undefined
  if (!error) return 'BENCH_WORLD: the world reports no error'
  const cause = (error.details?.cause ?? error.cause) as
    { stack?: string; message?: string } | undefined
  return [
    `BENCH_WORLD: ${error.code ?? 'ERROR'} ${error.message ?? ''}`.trim(),
    cause ? `cause: ${(cause.stack ?? cause.message ?? String(cause)).slice(0, 1500)}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

type PhysicsHeld = {
  physics?: { enabled?: boolean; error?: { code?: string; message?: string } | null }
}

/**
 * The failures of `world`'s physics, as a play's report says them: the play went on without its
 * physics, or with less of it, so its times are not the scene's. The engine holds the last one
 * alone: `look`, called at each image, keeps each it finds; `said` looks a last time, and says each
 * with whether the simulation still runs.
 */
export function watchPhysics(world: object) {
  const seen = new Set<NonNullable<NonNullable<PhysicsHeld['physics']>['error']>>()
  const look = () => {
    const error = (world as PhysicsHeld).physics?.error
    if (error) seen.add(error)
  }
  return {
    look,
    said() {
      look()
      const now = (world as PhysicsHeld).physics?.enabled ? 'it still runs' : 'it stopped'
      return Array.from(seen, ({ code = 'ERROR', message = '' }) =>
        `physics failed (${now}): ${code} ${message}`.trim(),
      )
    },
  }
}
