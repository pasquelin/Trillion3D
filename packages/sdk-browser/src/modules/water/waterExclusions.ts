import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import {
  waterExclusionVolumesOf,
  type WaterExclusionVolume,
} from '../../../../sdk-core/src/world/object/waterExclusionVolume.ts'
import { blendNodeOf } from '../../placement/hidden.ts'
import {
  WATER_EXCLUSION_BINDING,
  WaterExclusionTable,
  heldTable,
  sendTable,
  waterTableLayout,
  type WaterSessionTable,
} from './waterExclusionTable.ts'
import { waterShadeGroup, type WaterSceneGroups, type WaterTargets } from './waterTargets.ts'

/** What an image holds of the exclusion volumes: the volumes of the worlds its water bodies belong to, and the ranks of the water items
 *  each node carries (`blendState.waterRanks`). */
interface Gathered {
  /** The frame the volumes were gathered at, and the pass over the plan the ranks were taken from. */
  frame: number
  plan: number
  readonly volumes: Set<WaterExclusionVolume>
  /** The volumes the last gather found, each listed once, by index (`count` of them), and the gather each was last listed by
   *  (`seen`, by the count of gathers `gather`): the set is written again only when they differ from it. */
  readonly found: WaterExclusionVolume[]
  count: number
  gather: number
  readonly seen: WeakMap<WaterExclusionVolume, number>
  readonly ranks: Map<Object3D, number[]>
  /** The ranks of a body's water items, none where it carries none: the table's pack reads it (`waterSessionTable`), made once. */
  readonly rankOf: (body: Object3D) => readonly number[]
}

const gathered = new WeakMap<WebgpuPagesRuntime, Gathered>()
const none: readonly number[] = []

/** Lists a volume once a gather in the record it is called on (`Set.forEach`'s `thisArg`): one function for every gather, where a loop
 *  over a node's set made an iterator at each water item each image. */
function listOnce(this: Gathered, volume: WaterExclusionVolume) {
  if (this.seen.get(volume) === this.gather) return
  this.seen.set(volume, this.gather)
  this.found[this.count++] = volume
}

/** The set of the volumes written again from those the gather found, where they differ: a set emptied and filled again makes its
 *  table anew, so one that holds the same volumes is left as it is. The list is cut where it shrank, holding no volume gone. */
function settleVolumes(held: Gathered) {
  const { volumes, found, count } = held
  let same = count === volumes.size
  for (let k = 0; same && k < count; k++) same = volumes.has(found[k])
  if (!same) {
    if (volumes.size) volumes.clear()
    for (let k = 0; k < count; k++) volumes.add(found[k])
  }
  if (found.length !== count) found.length = count
}

/**
 * The exclusion volumes of the worlds the image's water belongs to, gathered once an image: the volumes again, the ranks of the water
 * items each node carries only at a new pass over the plan (`blendState.planPass`). Whether the water programs are the
 * variant that cuts the surface inside a volume (`waterWgsl`, `exclusion`) is whether the set is not empty. A gather that finds what
 * the last found makes nothing.
 */
export function waterExclusionVolumes(rt: WebgpuPagesRuntime) {
  const { blendState, run } = rt
  let held = gathered.get(rt)
  if (!held) {
    const ranks = new Map<Object3D, number[]>()
    const rankOf = (body: Object3D) => ranks.get(body) ?? none
    held = {
      frame: -1,
      plan: -1,
      volumes: new Set(),
      found: [],
      count: 0,
      gather: 0,
      seen: new WeakMap(),
      ranks,
      rankOf,
    }
    gathered.set(rt, held)
  }
  if (held.frame === run.frame && held.plan === blendState.planPass) return held
  held.frame = run.frame
  const { ranks } = held
  const replanned = held.plan !== blendState.planPass
  if (replanned) {
    held.plan = blendState.planPass
    ranks.clear()
  }
  held.gather++
  held.count = 0
  const { waterItems, waterRanks } = blendState
  for (let k = 0; k < waterItems.length; k++) {
    const node = blendNodeOf(waterItems[k])
    if (!node) continue
    // A node with no volume in its world lists none, making nothing.
    waterExclusionVolumesOf(node)?.forEach(listOnce, held)
    if (!replanned) continue
    const list = ranks.get(node)
    if (list) list.push(waterRanks[k])
    else ranks.set(node, [waterRanks[k]])
  }
  settleVolumes(held)
  return held
}

/**
 * The session's exclusion table (`blendState.waterTable`, `WaterSessionTable`), packed from the volumes of the image's worlds and sent to
 * its texture when it was repacked (the texels that differ only: `sendTable`), the group of the table alone made on the texture's view
 * (again when the table outgrew it). One for the session, whatever the water draws: the passes that cut the water's surface by it — the
 * front layer, the object shadows, the water's own — read it, and none of the water's targets holds it. The session's record itself is
 * answered: asked at each image by each of those passes, it makes nothing once its texture stands.
 */
function waterSessionTable(rt: WebgpuPagesRuntime, device: GPUDevice): WaterSessionTable {
  const { volumes, rankOf, plan } = waterExclusionVolumes(rt)
  const { blendState } = rt
  const table = blendState.waterTable?.table ?? new WaterExclusionTable()
  const repacked = table.pack(volumes, rankOf, plan)
  // Made zero with the table, whose words are zero until packed: it is sent them whenever they are packed.
  let held = blendState.waterTable
  if (!held) {
    const records = heldTable(device, table)
    const { view } = records.records
    held = blendState.waterTable = { table, held: records, view, group: tableGroup(device, view) }
  }
  if (repacked) sendTable(held.held, table)
  // A texture grown (the table outgrew it) is a view named by a group made anew.
  const { view } = held.held.records
  if (held.view !== view) {
    held.view = view
    held.group = tableGroup(device, view)
  }
  return held
}

/** The group of the table alone (`waterTableLayout`) on its texture's view `view`. */
const tableGroup = (device: GPUDevice, view: GPUTextureView) =>
  device.createBindGroup({
    label: 'Trillion3D water exclusion volumes',
    layout: waterTableLayout(device),
    entries: [{ binding: WATER_EXCLUSION_BINDING, resource: view }],
  })

/**
 * The groups of the water for the variant with exclusion volumes: the session's table alone (`waterSessionTable`), which the depth pass
 * binds, and the shading's, made on `targets`, the image's `scene` and the table's view (again when one moves; the composite reads no table). The record
 * is the scene's groups' own (`WaterSceneGroups.exclusionShade`), written in place: made again only with the table's view.
 */
export function waterExclusionsOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  targets: WaterTargets,
  scene: WaterSceneGroups,
) {
  const { view, group } = waterSessionTable(rt, device)
  let held = scene.exclusionShade
  if (held?.view !== view)
    scene.exclusionShade = held = {
      view,
      table: group,
      shade: waterShadeGroup(device, targets, scene, view),
    }
  held.table = group
  return held
}

/** The group of the table alone, for a pass before the water that cuts its surface (`waterTableLayout`): the session's table, packed and
 *  written as the water's own is. */
export const waterTableGroup = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  waterSessionTable(rt, device).group

/** The count of the times the session's exclusion table was rewritten (`WaterExclusionTable.revision`), the table packed as the water's own
 *  is: a pass that draws what the volumes cut keeps it to draw again when they moved. */
export const waterExclusionRevision = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  waterSessionTable(rt, device).table.revision
