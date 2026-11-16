// The casters of the translucent object shadows: the roots whose blended surface asks its shadow or
// whose nodes switch the volumetric translucent shadow on, found from the scene. What the blends'
// table asks ahead (`blend/objectShadow/objectShadowSelf.ts`, `askFirstTable`) reads whatever the
// shadows draw; the shadows' feed (`modules/shadows/perObject/objectShadowFeed.ts`) and their depth
// pass place their subjects by the same list. No pass.
import { offsetSwitchEdits } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { objectHoldsSwitches, switchesOfObject } from '../../../geometry/rows/page/offsetRow.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { rootSource } from '../../../placement/hidden.ts'
import { itemNode } from '../../../blend/items.ts'
import { holdRanks } from '../../../placement/ranks/rankMap.ts'
import { asksTransparentShadow } from '../../../materials/surface/transparentShadow.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { volumetricShadowsOn } from '../vsm/frame/vsmGates.ts'

/** A root that casts a translucent object shadow. */
export interface TranslucentCaster {
  /** The rank of the root in the cut. */
  readonly rank: number
  readonly node: Object3D
  /** The root's local box (min then max), in its node's space. */
  readonly localBox: ArrayLike<number>
  /** A blended surface of its node asks its shadow (`asksTransparentShadow`): it casts under any maps, the project switch off. */
  readonly asked: boolean
  /** Its node switches the volumetric translucent shadow on (`castVolumetricTranslucentShadow`): its other surfaces cast while those cast (`volumetricShadowsOn`). */
  readonly switched: boolean
}

interface Held {
  roots: unknown
  length: number
  switches: number
  /** The blend items the translucent nodes were read from: the list, its count and the class moves' parks and moves back (`retireRevision`). */
  blend: unknown
  items: number
  retires: number
  /** The volumetric shadows' switch the roots were walked under: with it off and no surface that asks, they are not walked. */
  volumetric: boolean
  /** The roots whose nodes switch the volumetric translucent shadow on and hold a box, scanned again only when the above moved. */
  candidates: TranslucentCaster[]
  /** The candidates that cast now (`castShadow`, `castsShadowMaps` read each call). */
  casters: TranslucentCaster[]
  /** The nodes that wear a translucent item, for the casters. */
  translucent: Set<Object3D>
  /** The nodes of those whose blended surface asks its shadow (`asksTransparentShadow`). */
  asking: Set<Object3D>
}
const held = new WeakMap<object, Held>()

/** Whether a candidate's node casts into the shadow maps now: the two flags it can be edited by any time, and, for a volumetric one, the
 *  switch that lets those cast (`volumetric`). */
const casts = (caster: TranslucentCaster, volumetric: boolean) =>
  (caster.asked || (caster.switched && volumetric)) &&
  caster.node.castShadow &&
  caster.node.castsShadowMaps

/** The state of a runtime, made at its first use. */
function heldOf(rt: WebgpuPagesRuntime): Held {
  let h = held.get(rt)
  if (!h) {
    held.set(
      rt,
      (h = {
        roots: undefined,
        length: -1,
        switches: -1,
        blend: undefined,
        items: -1,
        retires: -1,
        volumetric: false,
        candidates: [],
        casters: [],
        translucent: new Set(),
        asking: new Set(),
      }),
    )
    // The candidates name their roots by rank: a compaction of the ranks has them found again.
    const made = h
    holdRanks(rt.layout, 'objectShadowCasters', () => void (made.roots = undefined))
  }
  return h
}

/** The candidates of `roots` (`translucentCastersOf`) into `h`, found again: the roots whose
 *  blended item asks its shadow, or whose object switches the volumetric shadow on
 *  (`volumetric`) — none a class move retired, nor read off an item it retired: a node casts by
 *  the surface it wears, once. */
function findCandidates(
  h: ReturnType<typeof heldOf>,
  roots: WebgpuPagesRuntime['layout']['selectionRoots'],
  items: WebgpuPagesRuntime['blendState']['blendGpu'],
  volumetric: boolean,
) {
  h.candidates = []
  h.casters = []
  h.translucent.clear()
  h.asking.clear()
  for (const item of items) {
    const node = itemNode(item)
    if (!node || item.retired) continue
    h.translucent.add(node)
    if (asksTransparentShadow(item.surface)) h.asking.add(node)
  }
  // No surface asks and the volumetric shadows are off: no root can cast, none is walked.
  if (h.asking.size || volumetric)
    roots.forEach((root, rank) => {
      const node = rootSource(root)
      const box = root.localBox
      if (!node || !box || root.retired || !(box[3]! >= box[0]!)) return
      const asked = h.asking.has(node)
      const switched =
        objectHoldsSwitches(node) && switchesOfObject(node).castVolumetricTranslucentShadow
      if (asked || switched) h.candidates.push({ rank, node, localBox: box, asked, switched })
    })
}

/**
 * The casters of the cut: the roots whose blended surface asks its shadow or whose nodes switch the volumetric translucent shadow on,
 * found again when the roots (the list, its count, a compaction of their ranks), any node's switches or the blend items (the list, its count, a class move's park or move back) moved; of those, the ones whose node casts
 * now, chosen each call from the two flags and, for a volumetric one, `volumetric` (`volumetricShadowsOn`), a compare per candidate,
 * and handed back as the same list while the choice stands.
 */
export function translucentCastersOf(
  rt: WebgpuPagesRuntime,
  volumetric: boolean,
): readonly TranslucentCaster[] {
  const { blendGpu, retireRevision } = rt.blendState
  const h = heldOf(rt)
  const roots = rt.layout.selectionRoots
  const switches = offsetSwitchEdits()
  if (
    h.roots !== roots ||
    h.length !== roots.length ||
    h.switches !== switches ||
    h.blend !== blendGpu ||
    h.items !== blendGpu.length ||
    h.retires !== retireRevision ||
    h.volumetric !== volumetric
  ) {
    h.roots = roots
    h.length = roots.length
    h.switches = switches
    h.blend = blendGpu
    h.items = blendGpu.length
    h.retires = retireRevision
    h.volumetric = volumetric
    findCandidates(h, roots, blendGpu, volumetric)
  }
  // The held list stands while the candidates that cast are exactly its, in order.
  let at = 0
  let same = true
  for (const candidate of h.candidates)
    if (casts(candidate, volumetric)) {
      if (h.casters[at] !== candidate) same = false
      at++
    }
  if (!same || at !== h.casters.length)
    h.casters = h.candidates.filter((candidate) => casts(candidate, volumetric))
  return h.casters
}

/** The casters of the image (`translucentCastersOf`) under the volumetric shadows' switch: the one list the subjects and the depth pass
 *  both place by. */
export const objectShadowCastersOf = (rt: WebgpuPagesRuntime) =>
  translucentCastersOf(rt, volumetricShadowsOn(rt))

/** The casters' state of `rt` let go — the candidates, the casters and the nodes of the blend items they were found from —, found
 *  again from the scene by the next read (`translucentCastersOf`): the shadows module's stop (`releaseShadows`), after which the
 *  session holds no scene node for them. The state itself stays, as the ranks' holder names it (`holdRanks`). */
export function releaseTranslucentCasters(rt: object) {
  const h = held.get(rt)
  if (!h) return
  h.roots = h.blend = undefined
  h.candidates = []
  h.casters = []
  h.translucent.clear()
  h.asking.clear()
}

/** The nodes that wear a translucent item of the blends the casters were last found from (`translucentCastersOf`): one read an
 *  image, a lookup a caster after it. */
export const translucentNodesOf = (rt: WebgpuPagesRuntime): ReadonlySet<Object3D> =>
  heldOf(rt).translucent
