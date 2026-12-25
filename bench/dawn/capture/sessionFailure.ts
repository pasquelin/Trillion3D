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

/** The failure a world's physics holds, as a play's report says it, or null: the play went on
 *  without its physics, or with less of it, so its times are not the scene's. */
export function physicsFailure(world: object) {
  const { error } =
    (world as { physics?: { error?: { code?: string; message?: string } | null } }).physics ?? {}
  return error ? `physics failed: ${error.code ?? 'ERROR'} ${error.message ?? ''}`.trim() : null
}
