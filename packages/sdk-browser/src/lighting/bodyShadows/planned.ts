// What the frame knows of the body shadows before any of their passes runs, whatever their code
// does: the objects of the cut whose nodes cast them (`capsuleObjectsOf`), the view's settings
// (`capsuleSettingsOf`), the frame's sources the passes read (`capsuleSourcesOf`, `capsuleSourcesPlanned`)
// and whether this image draws indirect body shadows (`capsuleIndirectPlanned`), which the lit programs' key reads at
// the frame's entry (`frame/prepare/contractLight.ts`). Settings and the scene read, no pass: the
// passes are the shadows' code (`../../modules/shadows/bodyShadows/host.ts`).
import {
  BODY_SHADOW_RULES,
  capsuleIndirectOn,
  type BodyShadowSettings,
} from '../../../../sdk-core/src/contracts/bodyShadowOptions.ts'
import { resolveSettingsStamped } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { Skeleton } from '../../../../sdk-core/src/world/animation/engine.ts'
import { offsetSwitchEdits } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { objectHoldsSwitches, switchesOfObject } from '../../geometry/rows/page/offsetRow.ts'
import { rootSource } from '../../placement/hidden.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { FLAGS_VIEW } from '../../materials/surface/surfaceOutputs.ts'
import { skyLightReadOf } from '../../frame/render/skyLightState.ts'
import { bakedLightVolumeOf } from '../../modules/bakedLight/engine.ts'
import { shadowsOn } from '../shadows/pagedShadow/frame/pagedShadowGates.ts'
import type { CapsuleSources } from '../../modules/shadows/engine.ts'
import { restBodiesOf, type CapsuleObject } from './gather.ts'
import { minVisibilityOf } from './shapes.ts'
import { toHalf } from '../../../../math/src/float/half.ts'

/** The objects of a runtime's cut that cast body shadows, as last read. */
interface Scan {
  scanned:
    { roots: unknown; length: number; epoch: number; switches: number; left: number } | undefined
  objects: CapsuleObject[]
  /** The root each of `objects` was read of. */
  owners: { readonly left?: boolean }[]
  /** The frame's sources of the passes, written over at each ask (`capsuleSourcesOf`). */
  readonly sources: { -readonly [K in keyof CapsuleSources]: CapsuleSources[K] }
  /** The skeleton and body list the rest bodies were made for, by node. */
  bodies: WeakMap<
    Object3D,
    { list: unknown; skeleton: Skeleton | undefined; made: ReturnType<typeof restBodiesOf> }
  >
}

const scans = new WeakMap<object, Scan>()
const settings = {} as BodyShadowSettings

function scanOf(rt: object): Scan {
  let s = scans.get(rt)
  if (!s)
    scans.set(
      rt,
      (s = {
        scanned: undefined,
        objects: [],
        owners: [],
        sources: { depth: undefined as never, flags: undefined as never, gate: undefined as never },
        bodies: new WeakMap(),
      }),
    )
  return s
}

/** The objects of the cut whose nodes cast a body shadow, read again when the roots — their list, their count, the roots
 *  their ranks name (`ranksEpoch`, which a compaction of the ranks moves), how many were let go for good — or any node's switches moved. */
export function capsuleObjectsOf(rt: Pick<WebgpuPagesRuntime, 'layout'>): readonly CapsuleObject[] {
  const h = scanOf(rt)
  const roots = rt.layout.selectionRoots,
    epoch = rt.layout.ranksEpoch
  const switches = offsetSwitchEdits()
  const last = h.scanned
  const stands =
    last &&
    last.roots === roots &&
    last.length <= roots.length &&
    last.epoch === epoch &&
    last.switches === switches
  // Where roots alone joined, they alone are read.
  const from = stands ? last.length : 0,
    left = rt.layout.rootsLeft
  if (stands && from === roots.length && last.left === left) return h.objects
  h.scanned = { roots, length: roots.length, epoch, switches, left }
  const objects: CapsuleObject[] = [],
    owners: Scan['owners'] = []
  for (let rank = from; rank < roots.length; rank++) {
    const node = rootSource(roots[rank])
    if (!node || roots[rank].left || !objectHoldsSwitches(node)) continue
    const s = switchesOfObject(node)
    // An object that casts an indirect shadow needs no capsule when its mesh has a distance field (`capsuleIndirectFactors`).
    if (!(s.castCapsuleDirectShadow && s.shadowCapsules.length) && !s.castCapsuleIndirectShadow)
      continue
    const skeleton = (node as { skeleton?: Skeleton }).skeleton
    let rest = h.bodies.get(node)
    if (!rest || rest.list !== s.shadowCapsules || rest.skeleton !== skeleton)
      h.bodies.set(
        node,
        (rest = {
          list: s.shadowCapsules,
          skeleton,
          made: restBodiesOf(s.shadowCapsules, skeleton),
        }),
      )
    owners.push(roots[rank])
    objects.push({
      bodies: rest.made,
      skeleton,
      world: node.matrixWorld.elements as Float64Array,
      node,
      direct: s.castCapsuleDirectShadow,
      indirect: s.castCapsuleIndirectShadow,
      minVisibilityHalf: toHalf(minVisibilityOf(s.capsuleIndirectShadowMinVisibility)),
    })
  }
  return listed(h, from > 0, objects, owners)
}

/** The objects `h` holds — where it is `kept`, but those of the roots let go for good — and `objects` after them, each read of
 *  its root in `owners`: another list where one came or left, its readers tell it by what it is. */
function listed(h: Scan, kept: boolean, objects: CapsuleObject[], owners: Scan['owners']) {
  const stay = h.owners.map(({ left }) => kept && !left)
  if (kept && !objects.length && stay.every(Boolean)) return h.objects
  h.owners = [...h.owners.filter((_, k) => stay[k]), ...owners]
  return (h.objects = [...h.objects.filter((_, k) => stay[k]), ...objects])
}

/** The view's body shadow settings, read for the image: read again only where a setting was
 *  written since (`resolveSettingsStamped`), nothing made otherwise. */
export const capsuleSettingsOf = (rt: WebgpuPagesRuntime) =>
  resolveSettingsStamped(BODY_SHADOW_RULES, rt.context, settings)

/** Whether the frame can draw the capsule passes, before its depth is drawn: the device, the depth
 *  and the flags they read stand and the shadows are on. A test, nothing made: asked at every
 *  frame's entry (`capsuleIndirectPlanned`, `capsuleCastsDirect`). */
export const capsuleSourcesPlanned = (rt: WebgpuPagesRuntime) =>
  !!rt.gpu.device &&
  !!rt.vis.gpuHiz?.depth() &&
  !!rt.gpu.surfaces?.views()[FLAGS_VIEW] &&
  shadowsOn(rt)

/** The frame's sources of the capsule passes, or none while it cannot draw them
 *  (`capsuleSourcesPlanned`) or its depth is not drawn: one record of the session's, written over
 *  at each ask, nothing made. */
export function capsuleSourcesOf(rt: WebgpuPagesRuntime): CapsuleSources | undefined {
  if (!rt.run.depthDrawn || !capsuleSourcesPlanned(rt)) return undefined
  const sources = scanOf(rt).sources
  sources.depth = rt.vis.gpuHiz!.depth()!
  sources.flags = rt.gpu.surfaces!.views()[FLAGS_VIEW]!
  sources.sky = skyLightReadOf(rt)
  sources.lightmap = bakedLightVolumeOf(rt, rt.gpu.device!)
  sources.gate = rt.run.gate
  return sources
}

/** The frame's sources the session `rt` read last let go (`capsuleSourcesOf`): its image's targets, the
 *  sky light's read and the lightmap, other modules' — a module stopped after an image holds nothing
 *  through them. The shadows' frame's end and their stop (`endCapsuleImage`, `releaseBodyShadows`). */
export function forgetCapsuleSources(rt: object) {
  const sources = scans.get(rt)?.sources
  if (!sources) return
  sources.depth = sources.flags = sources.gate = undefined as never
  sources.sky = sources.lightmap = sources.objects = undefined
}

/** Whether an object of the cut casts body shadows of `kind`: indirect, or direct from bodies of
 *  its own. An indexed loop, nothing made: asked at every frame's entry. */
export function capsuleCasts(rt: WebgpuPagesRuntime, kind: 'direct' | 'indirect') {
  const objects = capsuleObjectsOf(rt)
  for (let at = 0; at < objects.length; at++) {
    const o = objects[at]
    if (kind === 'indirect' ? o.indirect : o.direct && o.bodies.length > 0) return true
  }
  return false
}

/**
 * Whether this image will draw indirect body shadows: an object casts them, the settings allow it and the frame has what the pass reads. Asked at the
 * frame's entry to pick the lit program (`pickKeyOf`): the program holds the code that reads the factors only then. Nothing made.
 */
export const capsuleIndirectPlanned = (rt: WebgpuPagesRuntime) =>
  capsuleCasts(rt, 'indirect') &&
  capsuleIndirectOn(capsuleSettingsOf(rt)) &&
  capsuleSourcesPlanned(rt)
