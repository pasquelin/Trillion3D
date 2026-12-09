// What the "real engine" proofs share: load a page module on Dawn (`onDawn.ts`), run it with the
// machine's WebGPU device, and return what the page answered, errors included.
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runOnDawn, loadPage } from './onDawn.ts'
import type { LobeReading } from '../../gpu/visibility/physicalLobesPage.ts'

/** One entry of the `events` array a page result reports diagnostics through. */
export interface PageProofEvent {
  phase: string
  context?: { reason?: string }
}

/** The page-result shape every proof of this kind asserts on (`assertSoundProof`), whatever else the
 *  page adds beside it. */
export interface PageProofResult {
  unavailable?: string | null
  error?: string | null
  errors?: string[]
  events?: PageProofEvent[]
}

/** Target of the call `runOnDawn` runs: the page module installed under `name`, with the method
 *  the proof asks to run. */
type PageTarget = { name: string; method: string }
type PageModule = Record<string, () => unknown>
type PageScope = typeof globalThis & Record<string, PageModule>

/**
 * Runs `method()` of the page module `page` on Dawn — `run` by default, the name the engine
 * pages carry — installed as `globalThis[name]`. `page` is an absolute path — a proof passes
 * `resolve(import.meta.dirname, '<page>.ts')`, its page lying beside it — or a path relative to
 * this kit folder. Returns the page result, its `errors` array completed by the errors nothing
 * caught while it ran.
 */
export async function runPageProof(
  page: string,
  name: string,
  method = 'run',
): Promise<PageProofResult> {
  await loadPage(resolve(import.meta.dirname, page), name)
  const pageErrors: string[] = []
  const result = (await runOnDawn(
    (target: PageTarget) => (globalThis as PageScope)[target.name][target.method](),
    { name, method },
    pageErrors,
  )) as PageProofResult
  return { ...result, errors: [...(result.errors ?? []), ...pageErrors] }
}

/** Whether `event` tells a failure: an uncaptured GPU error is announced as a loss with that reason,
 *  so a proof that provokes a loss of its own still fails on one the engine's work caused. */
export const failedEvent = (event: PageProofEvent) =>
  /failed/.test(event.phase) || event.context?.reason === 'uncaptured-error'

/** Checks every proof of this kind must pass before examining its own reading. */
export function assertSoundProof(result: PageProofResult): void {
  assert.equal(result.unavailable ?? null, null, String(result.unavailable))
  assert.equal(result.error ?? null, null, String(result.error))
  assert.deepEqual(result.errors, [])
  assert.ok(!(result.events ?? []).some(failedEvent), JSON.stringify(result.events))
}

/** The page result of `runPageProof`, once it passed the checks every proof of this kind passes
 *  (`assertSoundProof`). */
export async function soundPageProof(page: string, name: string, method?: string) {
  const result = await runPageProof(page, name, method)
  assertSoundProof(result)
  return result
}

/** Prints the adapter, the passes and the errors of a result that reports per-pass readings, then
 *  runs the checks every proof of this kind passes (`assertSoundProof`). */
export function publishAndVerify(
  result: PageProofResult & { adapter?: unknown; passes: unknown },
): void {
  console.log(
    JSON.stringify(
      {
        adapter: result.adapter ?? null,
        passes: result.passes,
        errors: result.errors,
      },
      null,
      2,
    ),
  )
  assertSoundProof(result)
}

/** Runs `method` of a lobes page (`soundPageProof`), checks the run sound, and returns the page's
 *  readings by case. */
export async function lobeReadings(page: string, name: string, method: string) {
  const result = await soundPageProof(page, name, method)
  return (result as PageProofResult & { readings: Record<string, LobeReading> }).readings
}

/** A lobe reading told in a failure: its spread along x and y, and its centre. */
export const lobeSpread = (r: LobeReading) => `x ${r.alongX}, y ${r.alongY}, centre ${r.centre}`

/** The rounding two images of one view drawn by two paths may differ by: the histories forget the
 *  images before to under a display step (`imagesToForget`), which may tip a channel's 8-bit
 *  rounding, never a whole step more. */
const ONE_STEP = 1

/** Two images of one view the engine drew by two programs — a surface with a zero map, drawn by the
 *  class that reads it, and one without — lie within `ONE_STEP` of each other on every channel, on a
 *  hundredth of the pixels at most: the two compute one lobe in another order of operations, which
 *  tips a channel's 8-bit rounding on a few pixels (17 and 18 of the lobe proofs' 9216, every compile
 *  waited for); a path that moves the image moves it farther, or everywhere. */
export function assertWithinAStep(a: number[], b: number[], what: string) {
  const { differentPixels, maxChannelError } = compareImages(a, b)
  assert.ok(
    maxChannelError <= ONE_STEP && differentPixels <= a.length / 4 / 100,
    `${what}: ${differentPixels} pixels apart, by ${maxChannelError}`,
  )
}
