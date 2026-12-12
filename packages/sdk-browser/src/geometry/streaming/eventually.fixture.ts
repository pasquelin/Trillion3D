import { turns } from '../../../../../tests/kit/turns.ts'
/** Waits, turn after turn, till `done()` holds: the event itself — a request sent, a refusal said,
 *  a page landed —, however slow the machine, never a fixed count of turns. The test's timeout
 *  bounds it, whatever clock the test mocks. */
export async function eventually(done: () => boolean) {
  while (!done()) await turns(1)
}

/** How long a wait for what must come holds before it fails: the work takes more turns of the event
 *  loop on a busy machine, never this long. */
const UNTIL_MS = 10_000

/** `eventually`, refused past `UNTIL_MS` of the page's clock, never passed on silently. */
export function until(done: () => boolean) {
  const end = performance.now() + UNTIL_MS
  return eventually(() => {
    if (done()) return true
    if (performance.now() > end) throw new Error(`waited ${UNTIL_MS} ms for ${done}`)
    return false
  })
}
