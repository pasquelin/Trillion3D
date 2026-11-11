import { copyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { bufferEntry, resourceEntry } from '../../gpu/bind/liveEntries.ts'
import { shadeBindEntries } from '../../gpu/bind/bindEntries.ts'
import { shadeResources } from '../../gpu/bind/shadeBindings.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { computeTextureEntry, computeUniformEntry } from '../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { wordsOf } from '../../gpu/core/wordViews.ts'
import { presentClassKeys } from '../../gpu/core/presentClasses.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { shadeLayoutEntries } from '../passes/shadeLayout.ts'
import { SHADE_UNIFORM } from '../shader/uniformLayout.ts'
import { DISPLACED_SHADE_BINDINGS, PRISM_UNIFORM } from './prismWgsl.ts'
import { tessellationWanted } from './wanted.ts'

/**
 * The resolve's side of a displaced pixel (`prismWgsl.ts`): which classes draw one, the group 0 their
 * pipelines read — the resolve's, plus the depth the visibility buffer resolved to and the view's
 * numbers — and what it holds each image. A scene that tessellates nothing has none of it: no key,
 * no group, no buffer.
 */

/** The group 0 of the classes that draw a displaced pixel: the resolve's entries, then the depth
 *  and `PrismUni`. */
export const displacedShadeLayout = oncePerDevice((device) =>
  device.createBindGroupLayout({
    entries: [
      ...shadeLayoutEntries(),
      computeTextureEntry(DISPLACED_SHADE_BINDINGS.depth, 'depth', '2d'),
      computeUniformEntry(DISPLACED_SHADE_BINDINGS.prism, {
        minBindingSize: PRISM_UNIFORM.words * 4,
      }),
    ],
  }),
)

/** What a runtime holds of the displaced pixels: the buffer of the view's numbers and the group,
 *  each made when first needed. */
type Held = {
  uniform?: GPUBuffer
  identity: ReturnType<typeof createWebgpuBindIdentity>
  group?: GPUBindGroup
}
const held = new WeakMap<object, Held>()
const heldOf = (rt: WebgpuPagesRuntime) => {
  let h = held.get(rt.vis)
  if (!h) held.set(rt.vis, (h = { identity: createWebgpuBindIdentity() }))
  return h
}

/**
 * The class keys of the clusters the image tessellates — displaced, and none of those the
 * tessellation leaves as they are (`UNTESSELLATED`) —, empty while the image tessellates nothing:
 * those classes shade through the displaced pipelines. Kept as the cluster records are written
 * (`WebgpuVisState.displacedClasses`).
 */
export function displacedKeys(rt: WebgpuPagesRuntime): readonly number[] {
  return tessellationWanted(rt) ? presentClassKeys(rt.vis.displacedClasses) : NONE
}
const NONE: readonly number[] = []

/** The class set and the census revision each census last had its displaced pipelines started at
 *  (`startDisplacedClasses`). */
const displacedAt = new WeakMap<object, { classes: object; revision: number }>()

/** By each frame entry, and by prepare once the programs the first image binds landed
 *  (`startProgramsAhead`): the displaced pipelines of every class a displaced surface of the scene
 *  draws under (`ShadeCensus.displaced`), started where the view tessellates, whichever rows are
 *  resident — the row a move streams in finds its own made, and its entry's ask
 *  (`askDisplacedClasses`) holds no frame. Started once a revision of the census and a class set
 *  (`displacedAt`): a start again of one started starts nothing, so an entry walks no class until
 *  the census is taken again or the set replaced. */
export function startDisplacedClasses(rt: WebgpuPagesRuntime) {
  const classes = rt.vis.shadeClasses,
    census = rt.vis.shadeCensus
  if (!classes || !census || !tessellationWanted(rt)) return
  const at = displacedAt.get(census)
  if (at?.classes === classes && at.revision === census.revision) return
  displacedAt.set(census, { classes, revision: census.revision })
  for (const key of census.displaced) classes.displaced(key).start()
}

/** Asks, off the frame, the displaced pipelines of the classes the image tessellates, and answers
 *  whether they are all compiled: the frame is held on them (`PreparedPipeline.ask`), the last
 *  resort where one started ahead (`startDisplacedClasses`) has not landed. */
export function askDisplacedClasses(rt: WebgpuPagesRuntime) {
  const classes = rt.vis.shadeClasses
  let ready = true
  if (classes)
    for (const key of displacedKeys(rt)) ready = classes.displaced(key).ask().ready && ready
  return ready
}

/** The words `writePrism` sends and the matrix it inverts in place: each write sets the same words,
 *  the frame's tessellation word holds 1 from the start, the others stay zero. */
const prism = new Float32Array(PRISM_UNIFORM.words),
  inverse = new Float64Array(16)
wordsOf(prism)[PRISM_UNIFORM.at.tessellation] = 1

/** The view's numbers, in a buffer made at the first image that needs them and written at each:
 *  the inverse of the resolve's `viewProj` — the matrix the shade uniform holds, jitter included —,
 *  the eye, whether the frame tessellated and the pixels it draws. */
function writePrism(rt: WebgpuPagesRuntime, device: GPUDevice, h: Held) {
  const bytes = ceilDiv(PRISM_UNIFORM.words, 4) * 16
  const buffer = (h.uniform ??= device.createBuffer({
    label: 'Trillion3D displaced resolve',
    size: bytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  }))
  const at = PRISM_UNIFORM.at
  copyMatrix4(inverse, rt.vis.shadeUniPacked, 0, SHADE_UNIFORM.at.viewProj)
  prism.set(invertMatrix4(inverse, inverse), at.invViewProj)
  prism.set(rt.run.gate.cam.eye, at.eye)
  prism.set(rt.gpu.targetSize, at.viewport)
  device.queue.writeBuffer(buffer, 0, prism)
  return buffer
}

/**
 * The group 0 of the displaced classes for this image: the resolve's own entries — read live, as the
 * resolve's group reads them — and the two it adds, made again only when a resource moved. Its
 * buffer is written first: the classes read it in this image's material pass.
 */
export function displacedGroup(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const h = heldOf(rt),
    layout = displacedShadeLayout(device)
  writePrism(rt, device, h)
  const entries = (h.identity.entries[0] ??= [
    ...shadeBindEntries(shadeResources(rt)),
    resourceEntry(DISPLACED_SHADE_BINDINGS.depth, () => rt.gpu.depthView),
    bufferEntry(DISPLACED_SHADE_BINDINGS.prism, () => h.uniform),
  ])
  if (h.identity.entriesMoved(layout)) h.group = undefined
  return (h.group ??= device.createBindGroup({ layout, entries }))
}
