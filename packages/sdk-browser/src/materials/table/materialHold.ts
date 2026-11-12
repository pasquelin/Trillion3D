/**
 * A RECORD HELD FROM A WRITE IN PLACE, WITH THE ROWS OF EVERY SURFACE THAT READS IT. A value written
 * in place — a cutoff, a graph, vertex colours, a second UV set, a displacement — that moves the
 * rows of a surface reading a record into a resolve class not compiled yet keeps the record and the
 * rows of all its wearers — its material's own surface and its variants (`variantPlain`), whose
 * values are one — as they were: the classes they wore are drawn with the values they wore, and the
 * classes they move into compile off the thread meanwhile, no frame waiting on them. Once all
 * landed, the record and every wearer's rows take the new values in one `follow`. A class is never
 * drawn over a record laid out for another, and no image waits on a compile.
 *
 * A source that joins wearing a held record waits for the hold to end (`holdEnds`,
 * `../../placement/append/classGate.ts`). An atlas slot the rows worn name stays resident while
 * they are held (`keepSlot`): a held record never reads a slot given back, or another texture's
 * taken there since.
 */
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { variantPlain } from '../../geometry/pages/surfaceVariant.ts'
import type { MaterialLayers } from '../../geometry/rows/page/pageRowMaterial.ts'
import type { SurfaceRow } from '../../geometry/rows/surfaceRow.ts'
import type { ClassKeys } from '../../visibility/passes/shadeCensus.ts'
import { PHYSICAL_COLOUR_MAP_FIELDS, PHYSICAL_MAP_FIELDS } from '../../visibility/materialType.ts'
import type { MaterialSurface } from './materialRecord.ts'
import { classMayMove, readAhead } from './materialSummary.ts'
import type { MaterialEntry, MaterialRecords } from './materialState.ts'

/** What the table asks of the session's classes (`./tableClasses.ts`, `sessionClasses`). */
export type TableClasses = {
  /** Adds to `waits` the classes the rows of `mat` draw under once they carry `ahead` that they do
   *  not carrying `worn`, on every geometry they are worn on, each once. */
  added(mat: MaterialSurface, worn: SurfaceRow, ahead: SurfaceRow, waits: ClassKeys): void
  /** Whether no class of `waits` still compiles in the set the frames draw with, each started now
   *  off the thread where it is not, never asked: no frame waits on it. One the device refused
   *  counts as landed, as an object's entry does not wait on it. */
  landed(waits: Readonly<ClassKeys>): boolean
}

/** What the material table keeps of its holds (`createMaterialRecords`), none at first. */
export const createHolds = () => ({
  /** What tells the classes a value written in place moves a surface's rows into, and whether
   *  they landed (`TableClasses`); none until the session's classes stand: no record is held
   *  then. */
  classes: undefined as TableClasses | undefined,
  /** The records held with their wearers' rows, in the order they were held — a list, walked by
   *  index, so a `follow` that tries them again allocates nothing; a record is held while it is
   *  in it (`isHeld`) —, and what a source joining a held record waits on, settled as one ends
   *  (`holdEnds`). */
  waiting: [] as MaterialEntry[],
  ended: undefined as ReturnType<typeof createDeferred<void>> | undefined,
  /** The atlas slots the session gave back while a held record read them — the colour atlas's
   *  positive, the data atlas's negative —, and what gives each back once none does
   *  (`keepSlot`). */
  kept: [] as number[],
  giveBack: undefined as ((kind: 'color' | 'data', slot: number) => void) | undefined,
  /** The surfaces whose rows took the values they were held from since the last
   *  `followReleased`, which clears it. */
  released: new Set<MaterialSurface>(),
})

/**
 * Whether the record of `entry` is held: the rows of a surface that reads it would move, read ahead
 * of them, into a class that still compiles (`TableClasses`). The classes they move into are
 * gathered anew into `entry.waits` and started. A wearer whose rows were never written wears no
 * class yet; one the collector took is let go. No record is held before the session's classes
 * stand. Read at a write, and once the classes waited on landed: never at each frame.
 */
export function recordWaits(p: MaterialRecords, entry: MaterialEntry, layers: MaterialLayers) {
  const { classes } = p
  if (!classes) return false
  const { wornBy } = entry
  let waits = entry.waits
  if (waits) waits.keys.length = waits.displaced.length = 0
  for (let at = wornBy.length - 1; at >= 0; at--) {
    const mat = wornBy[at].deref()
    if (!mat) {
      wornBy.splice(at, 1)
      continue
    }
    const seen = p.seen.get(mat)
    if (seen?.version === undefined) continue
    const ahead = readAhead(mat, layers)
    if (!classMayMove(seen, ahead)) continue
    waits ??= entry.waits = { keys: [], displaced: [] }
    classes.added(mat, seen.row, ahead.row, waits)
  }
  return !!waits && (waits.keys.length > 0 || waits.displaced.length > 0) && !classes.landed(waits)
}

/** Whether the hold of `entry`'s record may end: the classes it waits on landed, and none was
 *  added since — the census counted its wearers on another geometry meanwhile —. Read at each
 *  `follow` while it is held: nothing read ahead, nothing allocated, until they landed. A record is
 *  held only once the session's classes stand and its wearers wait on a class (`recordWaits`). */
export function holdLanded(p: MaterialRecords, entry: MaterialEntry, layers: MaterialLayers) {
  return p.classes!.landed(entry.waits!) && !recordWaits(p, entry, layers)
}

/** Whether `entry`'s record is held with its wearers' rows (`hold`). */
export const isHeld = (p: MaterialRecords, entry: MaterialEntry) => p.waiting.includes(entry)

/** `entry`'s record held with its wearers' rows, tried again at each `follow`. */
export function hold(p: MaterialRecords, entry: MaterialEntry) {
  if (!isHeld(p, entry)) p.waiting.push(entry)
}

/** `entry`'s hold ended: what waits on one ending asks again (`holdEnds`), and the slots kept for
 *  it that no other hold reads are given back. */
export function holdEnded(p: MaterialRecords, entry: MaterialEntry) {
  const place = p.waiting.indexOf(entry)
  if (place >= 0) p.waiting.splice(place, 1)
  p.ended?.resolve()
  p.ended = undefined
  for (let at = p.kept.length - 1; at >= 0; at--) {
    const code = p.kept[at],
      colour = code > 0,
      slot = colour ? code : -code
    if (heldReads(p, colour, slot)) continue
    p.kept.splice(at, 1)
    p.giveBack?.(colour ? 'color' : 'data', slot)
  }
}

/** Settles once a hold ends where a record one of `surfaces` reads is held — asked again then —;
 *  none where none is: what a source joining wearing them waits on before its classes are read. */
export function holdEnds(p: MaterialRecords, surfaces: Iterable<object>) {
  if (!p.waiting.length) return undefined
  for (const surface of surfaces) {
    const entry = p.entries.get(variantPlain(surface))
    if (entry && isHeld(p, entry)) return (p.ended ??= createDeferred()).promise
  }
  return undefined
}

/** Whether `row` names slot `slot` of the colour atlas, or of the data atlas where not `colour`:
 *  by one of its own maps, or of its lobes' (`PHYSICAL_COLOUR_MAP_FIELDS` the colour ones). */
function rowNames(row: SurfaceRow, colour: boolean, slot: number) {
  if (
    colour
      ? row.map === slot || row.emissive === slot || row.subsurface === slot
      : row.rough === slot || row.metal === slot || row.normal === slot || row.ao === slot
  )
    return true
  for (let at = 0; at < PHYSICAL_MAP_FIELDS.length; at++)
    if (
      row.lobeMaps[at] === slot &&
      PHYSICAL_COLOUR_MAP_FIELDS.has(PHYSICAL_MAP_FIELDS[at]) === colour
    )
      return true
  return false
}

/** Whether a held record reads slot `slot` of an atlas through the rows its wearers wore. */
function heldReads(p: MaterialRecords, colour: boolean, slot: number) {
  for (const entry of p.waiting)
    for (const worn of entry.wornBy) {
      const mat = worn.deref(),
        seen = mat && p.seen.get(mat)
      if (seen && rowNames(seen.row, colour, slot)) return true
    }
  return false
}

/** Whether slot `slot` of the atlas `kind`, which the session gives back now, is kept until the
 *  holds end: a held record reads it through the rows worn. It is given back by
 *  `MaterialRecords.giveBack` once none does (`holdEnded`). Slot 0 names no texture. */
export function keepSlot(p: MaterialRecords, kind: 'color' | 'data', slot: number) {
  const colour = kind === 'color'
  if (!p.waiting.length || slot === 0 || !heldReads(p, colour, slot)) return false
  p.kept.push(colour ? slot : -slot)
  return true
}

/** The device's resources gone: no record is held any longer, each wearer of one held written at
 *  its next read — as its version says —, and what waited on a hold ending asks again. The slots
 *  kept for them go with the texture streamer, destroyed beside the table
 *  (`../../frame/io/drops.ts`): none is given back. */
export function dropHolds(p: MaterialRecords) {
  p.kept.length = 0
  // Each hold ended in the order they were held, each leaving the list.
  while (p.waiting.length) {
    const entry = p.waiting[0]
    for (const worn of entry.wornBy) {
      const mat = worn.deref(),
        seen = mat && p.seen.get(mat)
      if (seen) seen.version = undefined
    }
    holdEnded(p, entry)
  }
}
