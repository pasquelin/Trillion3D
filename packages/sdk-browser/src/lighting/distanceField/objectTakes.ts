import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { flagsOf } from './objectCasting.ts'
import {
  noteRefined,
  takeModified,
  takeRefined,
  takeUpload,
  type ObjectTable,
  type TrackedObject,
  type TrackedRoot,
} from './objectTable.ts'
import type { ObjectSource } from './objectRecords.ts'
import { rowCopyCentre, rowFadeGroup } from '../../placement/rows/rows.ts'
import { transformPointRow } from '../../../../math/src/vector/vector.ts'

/**
 * WHAT A FRAME TAKES OF THE PLACEMENTS THE TRACKER KEEPS (`objectTracker.ts`): the records to write and the source each is read
 * from, the regions changed, the view distance's scale the draw distances are taken at.
 */

/** A source written over for each record. */
type Source = { -readonly [K in keyof ObjectSource]: ObjectSource[K] }

const NO_FIELD = undefined as unknown as MeshField,
  NO_WORLD: readonly number[] = []

const emptySource = (): Source => ({
  world: NO_WORLD,
  field: NO_FIELD,
  asset: 0,
  instance: 0,
  flags: 0,
  drawDistance: undefined,
  drawScale: 1,
  instanceDrawDistances: true,
  cullCentre: undefined,
})

/** A copy's centre in its mesh's frame, then in the world. */
const local = new Float64Array(3),
  cull = new Float64Array(3)

/** The point the placement of `root` is culled at by its draw distance when it is a copy that fades
 *  (`ObjectSource.cullCentre`): its whole copy's centre carried by its world; none for any other. */
function cullCentreOf(root: TrackedRoot) {
  if (!rowFadeGroup(root.placement)) return undefined
  rowCopyCentre(root.placement, local)
  for (let r = 0; r < 3; r++)
    cull[r] = transformPointRow(root.world.elements, r, local[0], local[1], local[2])
  return cull
}

/** `source` written with what `entry`'s records are made of, its draw distances at `drawScale`, an
 *  instance's culling it as `instances` says. */
function fillSource(source: Source, entry: TrackedObject, drawScale: number, instances: boolean) {
  const { root } = entry
  source.world = root.world.elements
  source.field = entry.field
  source.asset = entry.asset
  source.instance = entry.instance
  source.flags = flagsOf(entry.visible, entry.parked, entry.moving, entry.mark, entry.emits)
  source.drawDistance = root.drawDistance
  source.drawScale = drawScale
  source.instanceDrawDistances = instances
  source.cullCentre = cullCentreOf(root)
  return source
}

/** Hands the copies whose mesh took a mip to `mark`. */
export type RefinedCopies = (mark: (copy: TrackedObject) => void) => void

/** What a frame takes of `table`: the records to write, the regions changed. */
export function frameTakes(table: ObjectTable) {
  const { objects } = table
  // The one source the records are read from: a frame writes a record for each placement that moved.
  const source = emptySource()
  // The view distance's scale the records' draw distances were written at, and whether an
  // instance's culled it.
  let scaleWritten = 1,
    instancesWritten = true
  // The share of a voxel their surfaces were told off by, none before the first record.
  let shareWritten: number | undefined
  const refined: RefinedCopies = (mark) => takeRefined(table, mark)
  const allRefined: RefinedCopies = (mark) => takeRefined(table, mark, Infinity)
  return {
    /** The view distance's scale the draw distances are taken at from now on (`viewDistanceFactor`),
     *  and whether an instance's cull it (`cutDrawDistanceCulling`): another of either writes the
     *  records of every placement that names one again. */
    drawScale(scale: number, instances: boolean) {
      if (scale === scaleWritten && instances === instancesWritten) return
      scaleWritten = scale
      instancesWritten = instances
      for (let at = 0; at < objects.length; at++) if (objects[at].drawDistance) table.upload.add(at)
    },
    /** The share of a voxel the records tell their surfaces off by from now on
     *  (`meshFieldSurfaceBiasExpand`): another writes every record again. */
    surfaceShare(share: number) {
      if (share === shareWritten) return
      if (shareWritten !== undefined)
        for (let at = 0; at < objects.length; at++) table.upload.add(at)
      shareWritten = share
    },
    /** The record indices to write, ascending; the list is emptied. */
    takeUpload: () => takeUpload(table),
    /** The records of `indices` from `from` on, not written this frame, to be written the next. The
     *  frame's records are written: the source lets go of what it read, a field no placement holds
     *  any longer included. */
    requeue(indices: readonly number[], from: number) {
      for (let at = from; at < indices.length; at++) table.upload.add(indices[at])
      source.field = NO_FIELD
      source.world = NO_WORLD
    },
    /** The regions changed since the last call, per cache. */
    takeModified: () => takeModified(table),
    /** The copies of the meshes that took a mip, a bounded part of them a frame (`takeRefined`) or, for a `barrier`, them all; none once all
     *  were looked at. */
    refined: (barrier = false) =>
      table.refining.size ? (barrier ? allRefined : refined) : undefined,
    /** The meshes that took a mip, their copies to look at (`noteRefined`). */
    noteRefined: (refined: ReadonlySet<number>) => noteRefined(table, refined),
    /** The source of object `index`'s records: the tracker's own, written over by the next call
     *  (`createObjectBuffers` reads each before it asks the next), so read and never kept. */
    sourceOf: (index: number): ObjectSource =>
      fillSource(source, objects[index], scaleWritten, instancesWritten),
  }
}
