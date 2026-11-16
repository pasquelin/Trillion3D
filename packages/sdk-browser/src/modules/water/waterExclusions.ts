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
import { waterShadeGroup, type WaterTargets } from './waterTargets.ts'

/** What an image holds of the exclusion volumes: the volumes of the worlds its water bodies belong to, and the ranks of the water items
 *  each node carries (`blendState.waterRanks`). */
interface Gathered {
  /** The frame the volumes were gathered at, and the pass over the plan the ranks were taken from. */
  frame: number
  plan: number
  readonly volumes: Set<WaterExclusionVolume>
  readonly ranks: Map<Object3D, number[]>
  /** The ranks of a body's water items, none where it carries none: the table's pack reads it (`waterSessionTable`), made once. */
  readonly rankOf: (body: Object3D) => readonly number[]
}

const gathered = new WeakMap<WebgpuPagesRuntime, Gathered>()
const none: readonly number[] = []

/**
 * The exclusion volumes of the worlds the image's water belongs to, gathered once an image: the volumes again, the ranks of the water
 * items each node carries only at a new pass over the plan (`blendState.planPass`). Whether the water programs are the
 * variant that cuts the surface inside a volume (`waterWgsl`, `exclusion`) is whether the set is not empty.
 */
export function waterExclusionVolumes(rt: WebgpuPagesRuntime) {
  const { blendState, run } = rt
  let held = gathered.get(rt)
  if (!held) {
    const ranks = new Map<Object3D, number[]>()
    const rankOf = (body: Object3D) => ranks.get(body) ?? none
    gathered.set(rt, (held = { frame: -1, plan: -1, volumes: new Set(), ranks, rankOf }))
  }
  if (held.frame === run.frame && held.plan === blendState.planPass) return held
  held.frame = run.frame
  const { volumes, ranks } = held
  const replanned = held.plan !== blendState.planPass
  if (replanned) {
    held.plan = blendState.planPass
    ranks.clear()
  }
  volumes.clear()
  const { waterItems, waterRanks } = blendState
  for (let k = 0; k < waterItems.length; k++) {
    const node = blendNodeOf(waterItems[k])
    if (!node) continue
    for (const volume of waterExclusionVolumesOf(node) ?? []) volumes.add(volume)
    if (!replanned) continue
    const list = ranks.get(node)
    if (list) list.push(waterRanks[k])
    else ranks.set(node, [waterRanks[k]])
  }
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
 * binds, and the shading's, made on `targets` and the table's view (again when either moves; the composite reads no table).
 */
export function waterExclusionsOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  targets: WaterTargets,
) {
  const { view, group } = waterSessionTable(rt, device)
  if (targets.exclusionShade?.view !== view)
    targets.exclusionShade = { view, group: waterShadeGroup(device, targets, view) }
  return { table: group, shade: targets.exclusionShade.group }
}

/** The group of the table alone, for a pass before the water that cuts its surface (`waterTableLayout`): the session's table, packed and
 *  written as the water's own is. */
export const waterTableGroup = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  waterSessionTable(rt, device).group

/** The count of the times the session's exclusion table was rewritten (`WaterExclusionTable.revision`), the table packed as the water's own
 *  is: a pass that draws what the volumes cut keeps it to draw again when they moved. */
export const waterExclusionRevision = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  waterSessionTable(rt, device).table.revision
