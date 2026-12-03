/**
 * THE CLASSES THE CAPTURE OF THE IMPRINTS SHADES WITH, LANDED BEFORE IT SHADES: the imprint twins
 * (`ShadeClasses.imprints`) of the classes its views carry (`presentClassKeys`, `imprintClasses`) and of
 * every class the session's census counts (`ShadeCensus.keys`), which its next views carry. Each
 * one not compiled is swapped in (`compiledOrSwapped`): asked while the session loads, its first
 * image waiting for it; after it started, no frame held on it — the cache waits, its clocks with it
 * (`../frame.ts`, `updateImage`) —, a barrier waiting for it (`swapsSettled`), its landing drawing
 * the view again. One the device refused counts as landed: the capture shades without it, its imprints
 * unshaded, as the image's surfaces are (`shade.ts`, `dispatchClasses`). A class the capture shaded
 * without while it compiled would leave its imprints unshaded until they are captured again.
 */
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { presentClassKeys } from '../../../gpu/core/presentClasses.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { compiledOrSwapped, type LandingGate } from '../../deferred/compileLedger.ts'
import type { ShadeCensus } from '../../../visibility/passes/shadeCensus.ts'
import type { ShadeClasses } from '../../../visibility/passes/shadePipelines.ts'

/** What the last read found landed: the class set, the census and its revision, the views'. */
type Landed = {
  classes?: ShadeClasses
  census?: ShadeCensus
  censusAt: number
  presentAt: number
}

/** Whether no twin of `keys` in `imprints` still compiles on `device`, each not compiled swapped in —
 *  every one, whatever the first answers —: one refused counts as landed. */
function twinsLanded(
  device: GPUDevice,
  gate: LandingGate,
  imprints: ShadeClasses,
  keys: readonly number[],
) {
  let landed = true
  for (let at = 0; at < keys.length; at++) {
    const twin = imprints.of(keys[at]!)
    if (!compiledOrSwapped(device, twin, gate, CAUSE.programLanded) && twin.pending) landed = false
  }
  return landed
}

/** Whether the classes the capture of `rt`'s imprints on `device` shades with landed, as a function:
 *  read again only once the class set, the census or the views' classes moved since it found them
 *  all landed — a frame of a world whose classes stand walks no list and swaps in nothing. */
export function imprintClassesCompiled(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const last: Landed = { censusAt: -1, presentAt: -1 }
  return () => {
    const { shadeClasses: classes, shadeCensus: census, imprintClasses } = rt.vis
    if (!classes) return false
    // Listed first: a class the views came to carry moves their revision.
    const present = presentClassKeys(imprintClasses)
    const censusAt = census?.revision ?? -1
    if (
      last.classes === classes &&
      last.census === census &&
      last.censusAt === censusAt &&
      last.presentAt === imprintClasses.revision
    )
      return true
    const imprints = classes.imprints(),
      { gate } = rt.run
    // Both lists swapped in, whatever the first answers.
    const views = twinsLanded(device, gate, imprints, present),
      counted = !census || twinsLanded(device, gate, imprints, census.keys)
    if (!views || !counted) return false
    last.classes = classes
    last.census = census
    last.censusAt = censusAt
    last.presentAt = imprintClasses.revision
    return true
  }
}
