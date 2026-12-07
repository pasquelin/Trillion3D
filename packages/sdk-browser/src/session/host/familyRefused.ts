/**
 * The refusals of a family whose code did not load (`FAMILY_LOAD_FAILED`, `onDemand.ts`), the cause
 * of a failed import freed of the fragment of an address of a chunk's own as it is caught
 * (`cleaned`), and the judgement of an import that failed again with its origin answering
 * (`failedAgain`).
 */
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { letGo } from '../../geometry/cluster/activityWatch.ts'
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

/** The longest wait of each request of the judgement of an import that failed again
 *  (`failedAgain`): a short one, the family's round waiting on it. */
const CHECK_MS = 5_000

/** A type a browser runs as a module script. */
const JAVASCRIPT = /\b(?:java|ecma)script\b/i

/** The chunks of the CDN bundle a chunk's text imports: `./trillion3d-<name>.js`, beside it. */
const BUNDLE_IMPORT = /["'`]\.\/(trillion3d-[\w-]+\.js)["'`]/g

/** Whether `url` serves a module, past every cache, within `CHECK_MS`: answered `ok`, as
 *  JavaScript — its text where `whole` asks it (`''` else, its body let go at once) —; none
 *  else. */
async function servedCode(url: string, whole = false) {
  try {
    const signal = AbortSignal.timeout(CHECK_MS)
    const response = await fetch(url, {
      cache: 'no-store',
      signal,
      ...(whole ? {} : { headers: { Range: 'bytes=0-0' } }),
    })
    const code = response.ok && JAVASCRIPT.test(response.headers.get('content-type') ?? '')
    if (code && whole) return await response.text()
    letGo(response)
    return code ? '' : undefined
  } catch {
    return undefined
  }
}

/**
 * The refusal of `family`, whose import by `cause` (`cleaned`) failed again with its origin
 * answering. Asked at an address of its chunk's own, `head`, served as JavaScript: each chunk of
 * the bundle its text imports (`BUNDLE_IMPORT`) is asked past every cache; one absent or of another
 * type is named, absent or broken; all served, a module the chunk imports keeps the failure of its
 * fetch — no address of the chunk's own renews it — till the page reloads
 * (`details.keptDependency`). Else — no address of its own, its chunk not served so, or a chunk
 * that imports none, as a copy of a shipped file — the chunk itself is at fault.
 */
export async function failedAgain(family: string, cause: unknown, head: string | undefined) {
  const text = head && (await servedCode(head, true))
  if (!head || !text) return loadRefused(family, cause)
  const imports = new Set([...text.matchAll(BUNDLE_IMPORT)].map(([, name]) => name!))
  if (!imports.size) return loadRefused(family, cause)
  const addresses = [...imports].map((name) => new URL(name, head).href)
  const served = await Promise.all(addresses.map((address) => servedCode(address)))
  const broken = addresses.find((_, i) => served[i] === undefined)
  if (broken)
    return loadRefused(family, cause, `its module ${broken} is absent or broken (${cause})`)
  return loadRefused(
    family,
    cause,
    `its chunk ${head} is served, but a module it imports keeps the failure of its fetch in this page until the page reloads (${cause})`,
    { chunk: head, keptDependency: true },
  )
}
