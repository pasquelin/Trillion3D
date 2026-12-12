// THE IMAGE'S WORD ON THE TESSELLATION: written once a frame's entry, read by every reader of what
// the image draws of it (`tessellationWanted`, `./wanted.ts`). The tessellation's programs never
// hold a frame after the session's first image: an image that may tessellate draws its displaced
// surfaces flat until every program it binds of the tessellation landed, the set's landing drawing
// the view again once. The shadow maps' chain is none of them: asked ahead by its own set, its
// casters drawn flat while it compiles (`askTessellationShadows`); nor is the velocity stage's
// displaced program, which the stage swaps in on its own (`../../post/taa/velocityFrame.ts`).
// A displaced class joins the set compiled: the scene's are asked with the first image, an object's
// before it joins (`../../placement/append/classGate.ts`), a class a value written in place moves a
// surface into before its rows carry it (`../../materials/table/materialHold.ts`); a set that landed
// is not set back by a row of them streaming in.
import type { PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { compiledOrSwapped, firstImageShown } from '../../lighting/deferred/compileLedger.ts'
import { ProgramSet } from '../../lighting/deferred/programSet.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { presentClassKeys } from '../../gpu/core/presentClasses.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { askTessellationShadows, tessellationPrograms } from '../../modules/displacement/engine.ts'
import { noteTessellating, tessellationDrawable } from './wanted.ts'

type Vis = WebgpuPagesRuntime['vis']

/** What a runtime's word waits for: its programs, refilled where what they are made of moved, and
 *  their set, the one object the ledger follows to its landing; what they were filled from — the
 *  device, the kernels, the class set, the revision of the resident displaced classes and, before
 *  the session's first image, the census and its revision —; whether they landed, so an entry where
 *  none of it moved reads no program again; and whether the word was followed since the
 *  displacement's ask last took it (`takeFollowed`). */
type Waited = {
  programs: PreparedPipeline<unknown>[]
  set: ProgramSet
  device: GPUDevice | undefined
  kernels: readonly PreparedPipeline<unknown>[] | undefined
  classes: Vis['shadeClasses']
  revision: number
  census: Vis['shadeCensus']
  censusRevision: number
  landed: boolean
  followed: boolean
}
const waited = new WeakMap<WebgpuPagesRuntime, Waited>()

function waitedOf(rt: WebgpuPagesRuntime) {
  let held = waited.get(rt)
  if (held) return held
  const programs: PreparedPipeline<unknown>[] = []
  held = {
    programs,
    set: new ProgramSet('Trillion3D tessellation', programs),
    device: undefined,
    kernels: undefined,
    classes: undefined,
    revision: -1,
    census: undefined,
    censusRevision: -1,
    landed: false,
    followed: false,
  }
  waited.set(rt, held)
  return held
}

/** The kernels a planar mirror's raster binds where it cuts at its plane while the session's do not: those cut so,
 *  while it holds a raster cut at its plane (`WebgpuVisState.clipped`, `../../frame/render/clippedRaster.ts`); none
 *  else. */
export const mirrorKernels = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  rasters: Vis['rasters'],
) =>
  rt.vis.clipped && !rt.setup.clipping ? tessellationPrograms(device, true, rasters) : undefined

/** A planar mirror's kernels as one set, whether it landed (`mirrorKernelsReady`), for the kernels it was made of, and
 *  whether a kernel of them the device refused for good was said. */
type MirrorWaited = {
  kernels: readonly PreparedPipeline<unknown>[]
  set: ProgramSet
  landed: boolean
  said: boolean
}
const mirrorWaited = new WeakMap<WebgpuPagesRuntime, MirrorWaited>()

/**
 * Whether a planar mirror's view may draw its displaced surfaces: none drawn in this image, or the kernels cut at its
 * plane its raster binds landed (`mirrorKernels`), one refused for good said once. A set of their own, apart from the main view's: their compile holds
 * back the mirror's view alone (`clippedRasterReady`, `../../frame/render/clippedRaster.ts`) — nothing drawn rather than
 * a hole —, never the main view's tessellation, which goes on drawing its displaced surfaces; asked here, compiled
 * ahead with the session's where the graph outputs change (`../../frame/prepare/lateGraphs.ts`, `readerCompiles`), its
 * landing drawing the views again (`CAUSE.reflectionPrograms`).
 */
export function mirrorKernelsReady(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!tessellationDrawable(rt)) return true
  const kernels = mirrorKernels(rt, device, rt.vis.rasters)
  if (!kernels?.length) return true
  let held = mirrorWaited.get(rt)
  if (held?.kernels !== kernels) {
    held = {
      kernels,
      set: new ProgramSet('Trillion3D mirror tessellation', kernels),
      landed: false,
      said: false,
    }
    mirrorWaited.set(rt, held)
  }
  if (!held.landed)
    held.landed = compiledOrSwapped(device, held.set, rt.run.gate, CAUSE.reflectionPrograms)
  // Nothing rather than wrong: a kernel the device refused for good keeps the mirror's displaced surfaces from it for
  // the session, said once, as the refusal of its cut raster is (`../../frame/render/clippedRaster.ts`).
  if (!held.landed && !held.said && kernels.some(({ unavailable }) => unavailable)) {
    held.said = true
    rt.diag.diagnosticFailure(
      'planar-reflection-failed',
      new Error('PLANAR_MIRROR_TESSELLATION_REFUSED: a kernel cut at its plane refused for good'),
    )
  }
  return held.landed
}

/**
 * Refills `held.programs` with what the image binds of the tessellation on `device`, where it moved
 * since the last fill; whether it did. The kernels of the raster's instance (`tessellationPrograms`) — a planar
 * mirror's, cut at its plane, are a set of their own, which holds back its view alone (`mirrorKernelsReady`) —
 * and the displaced pipelines of every class a resident displaced surface draws under — and, while
 * the session has shown no image, of every class a displaced surface of the scene draws under
 * (`ShadeCensus.displaced`), as the first image waits for every class of the census
 * (`classSetLanded`): a row a move streams in later finds its own made. One set, one landing.
 */
function fillPrograms(rt: WebgpuPagesRuntime, device: GPUDevice, held: Waited) {
  const kernels = tessellationPrograms(device, !!rt.setup.clipping, rt.vis.rasters),
    classes = rt.vis.shadeClasses,
    keys = presentClassKeys(rt.vis.displacedClasses),
    revision = rt.vis.displacedClasses.revision,
    census = firstImageShown(device) ? undefined : rt.vis.shadeCensus,
    censusRevision = census ? census.revision : -1
  if (
    held.device === device &&
    held.kernels === kernels &&
    held.classes === classes &&
    held.revision === revision &&
    held.census === census &&
    held.censusRevision === censusRevision
  )
    return false
  held.device = device
  held.kernels = kernels
  held.classes = classes
  held.revision = revision
  held.census = census
  held.censusRevision = censusRevision
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one.
  const into = held.programs
  let n = 0
  if (kernels) for (let k = 0; k < kernels.length; k++) into[n++] = kernels[k]
  if (classes) {
    const scene = census?.displaced
    if (scene) for (const key of scene) into[n++] = classes.displaced(key)
    for (let k = 0; k < keys.length; k++)
      if (!scene?.has(keys[k]!)) into[n++] = classes.displaced(keys[k]!)
  }
  if (into.length !== n) into.length = n
  return true
}

/**
 * The image's word on the tessellation, written for every reader of it (`noteTessellating`): off
 * where the image may not tessellate (`tessellationDrawable`); else its programs (`fillPrograms`)
 * asked while the session has shown no image — the image waits for them, so it tessellates —, and
 * after it swapped in as one set (`compiledOrSwapped`): on once all landed, off meanwhile, no frame
 * held, the set's landing telling the frame gate once (`programLanded`). An entry where nothing the
 * set is made of moved, once it landed, reads none of its programs. Called at each frame's entry,
 * after the class set the image shades with is chosen, before anything reads the word.
 */
export function followTessellationReady(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!tessellationDrawable(rt)) return noteTessellating(rt, false)
  const held = waitedOf(rt)
  held.followed = true
  if (fillPrograms(rt, device, held)) held.landed = false
  if (!held.landed)
    held.landed = compiledOrSwapped(device, held.set, rt.run.gate, CAUSE.programLanded)
  noteTessellating(rt, held.landed || !firstImageShown(device))
  askTessellationShadows(rt, device)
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
