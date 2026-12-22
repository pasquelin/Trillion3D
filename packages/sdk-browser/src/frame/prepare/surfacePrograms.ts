/**
 * THE LIT PROGRAMS A SURFACE BRINGS BESIDE ITS RESOLVE CLASSES: the lobes' code, the contact rays the
 * shading models of a pixel cast, the toon diffuse. A surface that comes at run time — an object that
 * joins (`../../placement/append/classGate.ts`), a value written in place
 * (`../../materials/table/materialHold.ts`) — stays out, or as it was, until they landed: the image
 * goes on with the lit program in place, which lights every surface it shows. No frame waits for them
 * here; a frame waits only where a row wears such a surface all the same (`askLobedPrograms`).
 */
import { hasLightingLobes } from '../../materials/surface/physicalLobes.ts'
import { holdsPixelModels, isToonSurface } from '../../materials/surface/pixelModel.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { VisMaterial } from '../../visibility/materialType.ts'
import { closureTilesLanded } from '../../visibility/closureTiles/closureTiles.ts'
import { swapsSettled, trackSwapped } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { slotsClosuresLanded } from '../slots/run.ts'
import { bringsClosures } from './closures.ts'
import { NEEDS, wideKeyOf } from './contractLight.ts'
import { wantsContractLighting } from './lit.ts'

/** What `surface` asks of the lit program (`NEEDS`), 0 for a plain one. */
export const litNeedsOf = (rt: WebgpuPagesRuntime, surface: VisMaterial) =>
  (bringsClosures(rt, surface) ? NEEDS.closures : 0) |
  (hasLightingLobes(surface) ? NEEDS.lobes : 0) |
  (holdsPixelModels(surface) ? NEEDS.contact : 0) |
  (isToonSurface(surface) ? NEEDS.toon : 0)

/** The needs of the opaque of `pages` together: a transparent page is lit by its blend program. */
export function litNeedsOfPages(rt: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  let needs = 0
  for (const { transparent, material } of pages) if (!transparent) needs |= litNeedsOf(rt, material)
  return needs
}

/** The compile still in flight of what an image with surfaces of these `needs` binds beside their
 *  classes — the lit program, and for several closures a pixel the programs that read each
 *  (`closuresLanded`) —, started now where it was not; none once they landed, or were refused. */
export function litNeedsPending(rt: WebgpuPagesRuntime, needs: number) {
  if (!needs) return undefined
  const { deferred, device } = rt.gpu
  if (!deferred || !wantsContractLighting(rt)) return undefined
  const read = !(needs & NEEDS.closures) || !device || closuresLanded(rt, device)
  const pending = deferred.landing(wideKeyOf(rt, needs))
  // A page's read waits for it: the image it takes holds the change.
  if (pending && device) trackSwapped(device, pending, 'lit program')
  return pending ?? (read ? undefined : swapsSettled(device))
}

/** Whether what reads the closures past a pixel's first ended compiling — their tiles' list, the
 *  rows that gather or trace for each (`PassSlotCode.closuresLanded`) —, all started together. */
function closuresLanded(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const listed = closureTilesLanded(device, rt.run.gate)
  return slotsClosuresLanded(rt, device) && listed
}
