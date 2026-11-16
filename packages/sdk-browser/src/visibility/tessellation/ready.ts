// THE IMAGE'S WORD ON THE TESSELLATION: written once a frame's entry, read by every reader of what
// the image draws of it (`tessellationWanted`, `./wanted.ts`). The tessellation's programs never
// hold a frame after the session's first image: an image that may tessellate draws its displaced
// surfaces flat until every program it binds of the tessellation landed, the set's landing drawing
// the view again once.
import type { PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { compiledOrSwapped, firstImageShown } from '../../lighting/deferred/compileLedger.ts'
import { ProgramSet } from '../../lighting/deferred/programSet.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { presentClassKeys } from '../../gpu/core/presentClasses.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { displacedVelocityProgram } from '../../post/taa/velocityFrame.ts'
import {
  tessellationPrograms,
  tessellationShadowPrograms,
} from '../../modules/displacement/engine.ts'
import { noteTessellating, tessellationDrawable } from './wanted.ts'

/** What a runtime's word waits for: its programs, refilled at each entry, and their set, the one
 *  object the ledger follows to its landing; and whether the word was followed since the
 *  displacement's ask last took it (`takeFollowed`). */
type Waited = { programs: PreparedPipeline<unknown>[]; set: ProgramSet; followed: boolean }
const waited = new WeakMap<WebgpuPagesRuntime, Waited>()

/** Refills `into` with what the image binds of the tessellation on `device`: the kernels of the
 *  raster's instance (`tessellationPrograms`), the displaced pipelines of every class a resident
 *  displaced surface draws under, the shadow maps' chain where a kind of light casts tessellated
 *  shadows (`tessellationShadowPrograms`), and the velocity stage's displaced program where it is
 *  drawn: one set, one landing. */
function fillPrograms(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  into: PreparedPipeline<unknown>[],
) {
  into.length = 0
  const kernels = tessellationPrograms(device, !!rt.setup.clipping, rt.vis.rasters)
  if (kernels) for (const kernel of kernels) into.push(kernel)
  const classes = rt.vis.shadeClasses
  if (classes)
    for (const key of presentClassKeys(rt.vis.displacedClasses)) into.push(classes.displaced(key))
  const shadows = tessellationShadowPrograms(rt, device)
  if (shadows) for (const program of shadows) into.push(program)
  const velocity = displacedVelocityProgram(rt, device)
  if (velocity) into.push(velocity)
}

/**
 * The image's word on the tessellation, written for every reader of it (`noteTessellating`): off
 * where the image may not tessellate (`tessellationDrawable`); else its programs (`fillPrograms`)
 * asked while the session has shown no image — the image waits for them, so it tessellates —, and
 * after it swapped in as one set (`compiledOrSwapped`): on once all landed, off meanwhile, no frame
 * held, the set's landing telling the frame gate once (`programLanded`). Called at each frame's
 * entry, after the class set the image shades with is chosen, before anything reads the word.
 */
export function followTessellationReady(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!tessellationDrawable(rt)) return noteTessellating(rt, false)
  let held = waited.get(rt)
  if (!held) {
    const programs: PreparedPipeline<unknown>[] = []
    held = { programs, set: new ProgramSet('Trillion3D tessellation', programs), followed: false }
    waited.set(rt, held)
  }
  held.followed = true
  fillPrograms(rt, device, held.programs)
  const landed = compiledOrSwapped(device, held.set, rt.run.gate, CAUSE.programLanded)
  noteTessellating(rt, landed || !firstImageShown(device))
}

/** Whether the image's word of `rt` was followed with the displacement's code arrived since the
 *  last take, taken: a frame's entry follows it before its pass slots ask (`askEach`), so the
 *  displacement's ask, which follows it where the code arrived after the entry's own follow — the
 *  preparation's end —, finds it done and works it out no second time. */
export function takeFollowed(rt: WebgpuPagesRuntime) {
  const held = waited.get(rt)
  if (!held?.followed) return false
  held.followed = false
  return true
}
