/**
 * The refusals of a family whose code did not load (`FAMILY_LOAD_FAILED`, `onDemand.ts`), the cause
 * of a failed import freed of the fragment of an address of a chunk's own as it is caught
 * (`cleaned`), and the judgement of an import that failed again with its origin answering
 * (`failedAgain`).
 */
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { FAMILY_LOAD_FAILED_ID } from './familyLoadFailedId.ts'

/** The fragment of an address of a chunk's own, but its count (`onDemand.ts`, `ownAddress`). */
export const OWN_FRAGMENT = 't3d-import-'

/** That fragment, its count with it, in an address. */
const OWN_FRAGMENTS = new RegExp(`#${OWN_FRAGMENT}\\d+`, 'g')

/** `text` without the fragment of an address of a chunk's own. */
const plain = (text: string) => text.replace(OWN_FRAGMENTS, '')

/** A failed import's `cause`, its words free of an address of a chunk's own (`plain`) — no
 *  message, probe or verdict names one —: an error of the same kind where they named one, as it is
 *  else. */
export function cleaned(cause: unknown) {
  if (!(cause instanceof Error)) return cause
  const message = plain(cause.message)
  if (message === cause.message) return cause
  const copy = new (cause.constructor as new (message: string) => Error)(message)
  copy.stack = cause.stack && plain(cause.stack)
  return copy
}

/** The refusal of `family`, its import failing by `cause` (`cleaned`): `words` say why — its chunk
 *  absent or broken, the import's own words by default —, `details` more. */
export const loadRefused = (
  family: string,
  cause: unknown,
  words = String(cause),
  details: Record<string, unknown> = {},
) =>
  new EngineError(
    'FAMILY_LOAD_FAILED',
    `${FAMILY_LOAD_FAILED_ID} FAMILY_LOAD_FAILED: the ${family} family did not load: ${words}`,
    { id: FAMILY_LOAD_FAILED_ID, family, cause, ...details },
  )

/**
 * The refusal of `family`, whose import by `cause` (`cleaned`) failed again with its origin
 * answering. Asked at an address of its chunk's own, `head`, what can be told and no more: a module
 * of the family is absent from the server, or the browser keeps the failure of its fetch — no
 * address of the chunk's own renews a module the chunk imports — until the page reloads
 * (`details.maybeKept`); nothing more is asked of the server to tell them apart. Else — no address
 * of its own — the chunk itself is at fault.
 */
export function failedAgain(family: string, cause: unknown, head: string | undefined) {
  if (!head) return loadRefused(family, cause)
  return loadRefused(
    family,
    cause,
    `a module of this family failed to load: it is absent from the server, or the browser keeps its failed fetch until the page reloads (its chunk ${head}: ${cause})`,
    { chunk: head, maybeKept: true },
  )
}
