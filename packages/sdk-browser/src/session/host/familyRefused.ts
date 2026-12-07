/**
 * The refusals of a family whose code did not load (`FAMILY_LOAD_FAILED`, `onDemand.ts`), its
 * words and its cause free of the fragment of an address of a chunk's own (`plain`), and the
 * judgement of an import that failed again with its origin answering (`failedAgain`).
 */
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { probeOutcome, type ProbeAnswer } from '../../geometry/cluster/probe.ts'
import { FAMILY_LOAD_FAILED_ID } from './familyLoadFailedId.ts'

/** The fragment of an address of a chunk's own (`onDemand.ts`, `ownAddress`). */
const OWN_FRAGMENT = /#t3d-import-\d+/g

/** `text` without the fragment of an address of a chunk's own: no message, probe or verdict names
 *  one. */
export const plain = (text: string) => text.replace(OWN_FRAGMENT, '')

/** The words of a failed import's `cause`, no address of a chunk's own in them (`plain`). */
export const said = (cause: unknown) => plain(String(cause))

/** `cause`, its words free of an address of a chunk's own (`plain`): an error of the same kind
 *  where they named one, as it is else. */
export function cleaned(cause: unknown) {
  if (!(cause instanceof Error) || plain(cause.message) === cause.message) return cause
  const copy = new (cause.constructor as new (message: string) => Error)(plain(cause.message))
  copy.stack = cause.stack && plain(cause.stack)
  return copy
}

/** The refusal of `family`, its import failing by `cause`: `words` say why — its chunk absent or
 *  broken, the import's own words by default —, `details` more. */
export const loadRefused = (
  family: string,
  cause: unknown,
  words = said(cause),
  details: Record<string, unknown> = {},
) =>
  new EngineError(
    'FAMILY_LOAD_FAILED',
    `${FAMILY_LOAD_FAILED_ID} FAMILY_LOAD_FAILED: the ${family} family did not load: ${words}`,
    { id: FAMILY_LOAD_FAILED_ID, family, cause: cleaned(cause), ...details },
  )

/** The longest wait of each request of the judgement of an import that failed again
 *  (`failedAgain`): a short one, the family's round waiting on it. */
const CHECK_MS = 5_000

/** A type a browser runs as a module script. */
const JAVASCRIPT = /\b(?:java|ecma)script\b/i

/** Whether a probe's answer (`ProbeAnswer`) says a module served: `ok`, as JavaScript. */
const servedCode = (answer: ProbeAnswer | undefined) =>
  answer?.ok === true && JAVASCRIPT.test(answer.type)

/** The chunks of the CDN bundle a chunk's text imports: `./trillion3d-<name>.js`, beside it. */
const BUNDLE_IMPORT = /["'`]\.\/(trillion3d-[\w-]+\.js)["'`]/g

/** The text of `url`, past every cache, within `CHECK_MS`; none where it is not served `ok`. */
async function textOf(url: string) {
  try {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(CHECK_MS) })
    return response.ok ? await response.text() : undefined
  } catch {
    return undefined
  }
}

/** What a probe of `url` heard (`probeOutcome`), within `CHECK_MS`; none where it heard nothing
 *  readable. */
async function heardAt(url: string) {
  let heard: ProbeAnswer | undefined
  await probeOutcome(url, AbortSignal.timeout(CHECK_MS), (answer) => (heard = answer))
  return heard
}

/**
 * The refusal of `family`, whose import by `cause` failed again with its origin answering. Asked at
 * an address of its chunk's own, `head` — its chunk, whose probe heard `answer` —, served as
 * JavaScript: each chunk of the bundle its text imports (`BUNDLE_IMPORT`) is probed past every
 * cache; one absent or of another type is named, absent or broken; all served, a module the chunk
 * imports keeps the failure of its fetch — no address of the chunk's own renews it — till the page
 * reloads (`details.keptDependency`). Else — no address of its own, its chunk not served so, or a
 * chunk that imports none, as a copy of a shipped file — the chunk itself is at fault.
 */
export async function failedAgain(
  family: string,
  cause: unknown,
  head: string | undefined,
  answer: ProbeAnswer | undefined,
) {
  const text = head && servedCode(answer) ? await textOf(head) : undefined
  const imports = [...new Set([...(text ?? '').matchAll(BUNDLE_IMPORT)].map(([, name]) => name!))]
  if (!head || !imports.length) return loadRefused(family, cause)
  const addresses = imports.map((name) => new URL(name, head).href)
  const answers = await Promise.all(addresses.map(heardAt))
  const broken = addresses.find((_, i) => !servedCode(answers[i]))
  if (broken)
    return loadRefused(family, cause, `its module ${broken} is absent or broken (${said(cause)})`)
  return loadRefused(
    family,
    cause,
    `its chunk ${head} is served, but a module it imports keeps the failure of its fetch in this page until the page reloads (${said(cause)})`,
    { chunk: head, keptDependency: true },
  )
}
