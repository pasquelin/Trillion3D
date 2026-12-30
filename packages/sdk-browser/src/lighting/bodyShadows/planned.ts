// What the frame knows of the body shadows before any of their passes runs, whatever their code
// does: the objects of the cut whose nodes cast them (`capsuleObjectsOf`), the view's settings
// (`capsuleSettingsOf`), the frame's sources the passes read (`capsuleSourcesOf`, `capsuleSourcesPlanned`)
// and whether this image draws indirect body shadows (`capsuleIndirectPlanned`), which the lit programs' key reads at
// the frame's entry (`frame/prepare/contractLight.ts`). Settings and the scene read, no pass: the
// passes are the shadows' code (`../../modules/shadows/bodyShadows/host.ts`).
import { createLookedRanks } from '../../geometry/selection/lookedRanks.ts'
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
    | {
        roots: unknown
        length: number
        epoch: number
        switches: number
        left: number
        seats: number
      }
    | undefined
  objects: CapsuleObject[]
  /** The object read of each rank whose node casts, and what tells the ranks to read. */
  readonly casting: Map<number, CapsuleObject>
  readonly looked: ReturnType<typeof createLookedRanks>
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
        casting: new Map(),
        looked: createLookedRanks(),
        sources: { depth: undefined as never, flags: undefined as never, gate: undefined as never },
        bodies: new WeakMap(),
      }),
    )
  return s
}

/** The objects of the cut whose nodes cast a body shadow, read again where a root joined, was let go for good or re-seated on another
 *  node (`NodeIndex.revision`) — of the roots written since alone (`createLookedRanks`) —, and of every one where the roots their
 *  ranks name (`ranksEpoch`) or any node's switches moved. */
export function capsuleObjectsOf(rt: Pick<WebgpuPagesRuntime, 'layout'>): readonly CapsuleObject[] {
  const h = scanOf(rt),
    { selectionRoots: roots, ranksEpoch: epoch, rootsLeft: left } = rt.layout,
    seats = rt.layout.rootIndex.revision,
    switches = offsetSwitchEdits(),
    last = h.scanned
  const stands =
    !!last &&
    last.roots === roots &&
    last.length <= roots.length &&
    last.epoch === epoch &&
    last.switches === switches
  if (stands && last.length === roots.length && last.left === left && last.seats === seats)
    return h.objects
  h.scanned = { roots, length: roots.length, epoch, switches, left, seats }
  return readCasting(h, roots, epoch, !stands)
}

/** The roots that may cast otherwise read, every one where `whole`: another list where one came or left, its readers tell it by
 *  what it is. A function of its own: its closure would make a context at every ask of `capsuleObjectsOf`. */
function readCasting(
  h: Scan,
  roots: WebgpuPagesRuntime['layout']['selectionRoots'],
  epoch: number,
  whole: boolean,
) {
  let moved = whole
  if (whole) h.casting.clear()
  h.looked(roots, roots.length, epoch, whole, (rank) => {
    const root = roots[rank],
      node = root.left ? undefined : rootSource(root)
    if (h.casting.get(rank)?.node === node) return
    const object = node && castingObject(h, node)
    if (object) h.casting.set(rank, object)
    else if (!h.casting.delete(rank)) return
    moved = true
  })
  return moved ? (h.objects = [...h.casting.values()]) : h.objects
}

/** What `node` casts of a body shadow, none where its switches ask none. */
function castingObject(h: Scan, node: Object3D): CapsuleObject | undefined {
  if (!objectHoldsSwitches(node)) return undefined
  const s = switchesOfObject(node)
  // An object that casts an indirect shadow needs no capsule when its mesh has a distance field (`capsuleIndirectFactors`).
  if (!(s.castCapsuleDirectShadow && s.shadowCapsules.length) && !s.castCapsuleIndirectShadow)
    return undefined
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
  return {
    bodies: rest.made,
    skeleton,
    world: node.matrixWorld.elements as Float64Array,
    node,
    direct: s.castCapsuleDirectShadow,
    indirect: s.castCapsuleIndirectShadow,
    minVisibilityHalf: toHalf(minVisibilityOf(s.capsuleIndirectShadowMinVisibility)),
  }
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
