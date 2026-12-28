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
 * A source that joins wearing a held record waits for that hold to end (`holdEnds`,
 * `../../placement/append/classGate.ts`). A record PINS the atlas slots it reads while it is held —
 * those its wearers' rows wore name, its graph block's, its height map's —, or while it keeps a
 * program worn (`acceptHold`) — its graph block's, written again with that program at each write —
 * (`repin`, `MaterialEntry.pins`): the session's release of a slot pinned waits until no record
 * pins it, the texture's link to it kept meanwhile (`defersRelease`), so a held record never reads
 * a slot given back, or another texture's taken there since, and a record written again with the
 * program it keeps finds its textures where they lie. A slot so let go of that the session wears
 * again is the session's (`dropsRelease`).
 *
 * A graph read while the material graph's compiler is absent holds nothing: the surface is read as
 * one with no graph and written again once it arrived (`awaitCompiler`).
 */
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { variantPlain } from '../../geometry/pages/surfaceVariant.ts'
import type { MaterialLayers } from '../../geometry/rows/page/pageRowMaterial.ts'
import type { SurfaceRow } from '../../geometry/rows/surfaceRow.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { ClassKeys } from '../../visibility/passes/shadeCensus.ts'
import { PHYSICAL_COLOUR_MAP_FIELDS, PHYSICAL_MAP_FIELDS } from '../../visibility/materialType.ts'
import type { MaterialSurface } from './materialRecord.ts'
import { classMayMove, readAhead, type Ahead } from './materialSummary.ts'
import { displacementSlot } from './displacementRecord.ts'
import { graphSlots } from './graphRecord.ts'
import { compilerAbsent } from '../graph/graphCompiler.ts'
import { sameProgram } from '../graph/surfaceProgram.ts'
import type { MaterialEntry, MaterialRecords, SurfaceSeen } from './materialState.ts'

/** What a held record waits on (`MaterialEntry.waits`): the classes its wearers' rows move into
 *  (`TableClasses.added`), and the wearers whose rows move onto another program, which the rasters
 *  must hold before the rows carry it (`TableClasses.landed`), with the set last found holding them
 *  (`RastersFound`); and the lit programs its wearers ask (`litNeedsOf`, their bits together);
 *  and, where one comes to emit or occlude, the classes that write that layer (`layer`): the record's
 *  emission is read by the bounce's captures, which would light the scene by a surface not seen to
 *  glow yet. */
export type HoldWaits = ClassKeys &
  RastersFound & { surfaces: MaterialSurface[]; lit: number; layer: boolean }

/** The rasters last found holding the programs of a hold's wearers (`TableClasses.landed`), none
 *  since its waits were gathered anew (`recordWaits`): read again only once another set is in
 *  place. */
type RastersFound = { rastersFound?: object }

/** What the table asks of the session's classes (`./tableClasses.ts`, `sessionClasses`). */
export type TableClasses = {
  /** Adds to `waits` the classes the rows of `mat` draw under once they carry `ahead` that they do
   *  not carrying `worn`, on every geometry they are worn on, each once. */
  added(
    mat: MaterialSurface,
    worn: SurfaceRow,
    ahead: SurfaceRow,
    waits: ClassKeys & Pick<HoldWaits, 'lit' | 'layer'>,
  ): void
  /** Whether the rasters the frames draw with hold the programs of the graphs `waits.surfaces`
   *  wear — a row that carried one they lack would be drawn without its cutout or its offset —, and
   *  no class nor lit program of `waits` still compiles in the set the frames draw with, each started now off the
   *  thread where it is not, never asked: no frame waits on them. The classes are started once the
   *  rasters hold the programs: a class is made over them. One the device refused counts as landed,
   *  as an object's entry does not wait on it. */
  landed(
    waits: Readonly<ClassKeys> &
      RastersFound & {
        readonly surfaces: readonly MaterialSurface[]
        readonly lit: number
        readonly layer: boolean
      },
  ): boolean
  /** Whether a graph `waits.surfaces` wear brings a program the device refused to make the rasters'
   *  modules of, which no set will hold: the hold ends on the program its wearers wore, every other
   *  value written with it (`acceptHold`), once the classes that moves their rows into landed — the
   *  last graph drawn whole, never without its cutout, never held for ever. */
  refused(waits: { readonly surfaces: readonly MaterialSurface[] }): boolean
}

/** What the material table keeps of its holds (`createMaterialRecords`), none at first. */
export const createHolds = () => ({
  /** What tells the classes a value written in place moves a surface's rows into, and whether
   *  they landed (`TableClasses`); none until the session's classes stand: no record is held
   *  then. */
  classes: undefined as TableClasses | undefined,
  /** The records held with their wearers' rows, in the order they were held — a list, walked by
   *  index, so a `follow` that tries them again allocates nothing; a record is held while it is
   *  in it (`isHeld`). */
  waiting: [] as MaterialEntry[],
  /** How many records pin each atlas slot (`MaterialEntry.pins`), by its code (`codeOf`); the
   *  slots among them the session let go of meanwhile, each with the texture whose link to it goes
   *  with it — none for a slot alone, one a texture left (`defersRelease`) —; and what gives each
   *  back once no record pins it (`unpin`). */
  pinned: new Map<number, number>(),
  letGo: new Map<number, Texture | undefined>(),
  giveBack: undefined as
    ((kind: 'color' | 'data', slot: number, texture: Texture | undefined) => void) | undefined,
  /** The surfaces whose rows took the values they were held from since the last
   *  `followReleased`, which clears it. */
  released: new Set<MaterialSurface>(),
  /** The records whose write no one followed yet (`deferWrites`): the write of one, held first or
   *  not, hands its wearers to `followReleased`, once. */
  deferred: new Set<MaterialEntry>(),
  /** The records of the surfaces read wearing a graph while the material graph's compiler was absent
   *  (`awaitCompiler`), their wearers written again once it arrived; a record the collector took
   *  leaves it, so no surface let go is kept for it. */
  compiling: new Set<MaterialEntry>(),
  /** The records that keep a program worn since their hold ended on one the device refused
   *  (`MaterialEntry.keepsProgram`), until their graph's program is no longer refused; a record
   *  the collector took leaves it. Read again at the next `follow` once marks are lifted
   *  (`rereadAccepted`). */
  accepted: new Set<MaterialEntry>(),
  rereadAccepted: false,
})

/**
 * Keeps `entry`, the record `mat` reads, among those whose wearers are written again once the
 * material graph's compiler arrived (`compiling`), where `mat` wears a graph and the compiler is
 * absent (`compilerAbsent`, which starts its round and has the view drawn again once it arrived) — on
 * its way, or its round refused, which is no refusal of the graph. Nothing is held: before the compiler first arrived no surface ever wore a
 * compiled graph, so a surface so read — first read, or written in place — is read now as one with no
 * graph (`programOf` gives none), every other value it brings taken at once, and written with its
 * graph by the first `follow` after it arrived.
 */
export function awaitCompiler(p: MaterialRecords, mat: MaterialSurface, entry: MaterialEntry) {
  if (mat.graph && compilerAbsent()) p.compiling.add(entry)
}

/**
 * Whether the write of a surface whose rows wear `seen` and would carry `ahead` (`readAhead`) may
 * hold `entry`'s record or end its hold, its wearers read then (`recordWaits`): the session's
 * classes stand, and the record is held, or the surface is read for the first time (`first`), or
 * its own rows move class (`classMayMove`). A write that leaves the surface's rows in their class
 * moves no other wearer's: their values are one, and what a variant adds to its rows — its faces,
 * its vertex colours — no write changes. A colour or a factor written so reads no other wearer:
 * nothing more than its own rows read.
 */
export const writeMayHold = (
  p: MaterialRecords,
  entry: MaterialEntry,
  seen: SurfaceSeen,
  ahead: Readonly<Ahead>,
  first: boolean,
) => !!p.classes && (first || isHeld(p, entry) || classMayMove(seen, ahead))

/**
 * Whether the record of `entry` is held: the rows of a surface that reads it would move, read ahead
 * of them, into a class that still compiles (`TableClasses`). The classes they move into are
 * gathered anew into `entry.waits` and started. A wearer whose rows were never written wears no
 * class yet; one the collector took is let go. No record is held before the session's classes
 * stand. Read at a write that may move a class (`writeMayHold`), and once the classes waited on
 * landed: never at each frame.
 */
export function recordWaits(p: MaterialRecords, entry: MaterialEntry, layers: MaterialLayers) {
  const { classes } = p
  if (!classes) return false
  const { wornBy } = entry
  let waits = entry.waits
  if (waits) {
    waits.keys.length = waits.displaced.length = waits.surfaces.length = 0
    waits.rastersFound = undefined
    waits.lit = 0
    waits.layer = false
  }
  for (let at = wornBy.length - 1; at >= 0; at--) {
    const mat = wornBy[at].deref()
    if (!mat) {
      wornBy.splice(at, 1)
      continue
    }
    const seen = p.seen.get(mat)
    if (seen?.version === undefined) continue
    const ahead = readAhead(p.ahead, mat, layers, entry.keepsProgram)
    if (!classMayMove(seen, ahead)) continue
    waits ??= entry.waits = { keys: [], displaced: [], surfaces: [], lit: 0, layer: false }
    classes.added(mat, seen.row, ahead.row, waits)
    // A wearer whose program stays wears one the rasters in place hold: asked of them alone where it
    // moves. Never where its record keeps a program worn, its graph's own refused: its rows move
    // onto that program, which every set of graph outputs keeps (`MaterialTable.keptPrograms`),
    // though a wearer first read during the hold carries the refused one in its rows — and the
    // rasters are asked of a surface by its graph's program, the refused one, which no set holds.
    if (!entry.keepsProgram && !sameProgram(seen.row.graph, ahead.row.graph))
      waits.surfaces.push(mat)
  }
  if (!waits || !(waits.keys.length || waits.displaced.length || waits.lit || waits.layer))
    return false
  return !classes.landed(waits)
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

/** `entry`'s hold ended: what waits on it asks again (`holdEnds`) — what waits on another hold
 *  sleeps on —, and its pins taken anew (`repin`): the slots only the hold read let go of. */
export function holdEnded(p: MaterialRecords, entry: MaterialEntry) {
  const place = p.waiting.indexOf(entry)
  if (place >= 0) p.waiting.splice(place, 1)
  entry.ended?.resolve()
  entry.ended = undefined
  repin(p, entry)
}

/** Settles once the hold of a held record one of `surfaces` reads ended — asked again then —; none
 *  where none is: what a source joining wearing them waits on before its classes are read. */
export function holdEnds(p: MaterialRecords, surfaces: Iterable<object>) {
  if (!p.waiting.length) return undefined
  for (const surface of surfaces) {
    const entry = p.entries.get(variantPlain(surface))
    if (entry && isHeld(p, entry)) return (entry.ended ??= createDeferred()).promise
  }
  return undefined
}

/** Whether the record `surface` reads is held: what is drawn of it is what it wore, not what it
 *  says. Allocation-free. */
export function holdsSurface(p: MaterialRecords, surface: object) {
  if (!p.waiting.length) return false
  const entry = p.entries.get(variantPlain(surface))
  return !!entry && isHeld(p, entry)
}

/** The code of slot `slot` of the atlas `kind` among the pins: the colour atlas's slot, the data
 *  atlas's negative. */
const codeOf = (kind: 'color' | 'data', slot: number) => (kind === 'color' ? slot : -slot)

/** Slot `slot` of the atlas `kind` added to `into` by its code (`codeOf`); slot 0 names no
 *  texture. */
function note(into: number[], kind: 'color' | 'data', slot: number) {
  if (slot !== 0) into.push(codeOf(kind, slot))
}

/** The slots `row` names, by its own maps and its lobes' (`PHYSICAL_COLOUR_MAP_FIELDS` the colour
 *  ones), added to `into`. */
function rowSlots(row: SurfaceRow, into: number[]) {
  note(into, 'color', row.map)
  note(into, 'color', row.emissive)
  note(into, 'color', row.subsurface)
  note(into, 'data', row.rough)
  note(into, 'data', row.metal)
  note(into, 'data', row.normal)
  note(into, 'data', row.ao)
  for (let at = 0; at < PHYSICAL_MAP_FIELDS.length; at++)
    note(
      into,
      PHYSICAL_COLOUR_MAP_FIELDS.has(PHYSICAL_MAP_FIELDS[at]) ? 'color' : 'data',
      row.lobeMaps[at],
    )
}

/** The slots `entry`'s record pins now, added to `into`: held, those its wearers' rows wore name
 *  (`rowSlots`), its graph block's as last written (`graphSlots`) and its height map's
 *  (`displacementSlot`), none of them written again until the hold ends; keeping a program worn,
 *  its graph block's, written with that program at each write. None otherwise. `held`: whether
 *  the record is held (`isHeld`). */
function slotsPinned(p: MaterialRecords, entry: MaterialEntry, held: boolean, into: number[]) {
  if (!held && !entry.keepsProgram) return
  if (entry.graph) graphSlots(p.ints, entry.graph, into)
  if (!held) return
  note(into, 'data', displacementSlot(p.displaced, entry.rank))
  const { wornBy } = entry
  for (let at = 0; at < wornBy.length; at++) {
    const mat = wornBy[at].deref(),
      seen = mat && p.seen.get(mat)
    if (seen) rowSlots(seen.row, into)
  }
}

/**
 * `entry`'s pins taken anew from what its record reads now (`slotsPinned`), the new ones taken
 * before the old are let go (`unpin`): a slot it still reads is never given back between them. The
 * one place pins move, read wherever the record may start or stop being held or keeping a program,
 * or its graph block was written again: at the end of each write of the record (`refresh`), and as
 * its hold ends (`holdEnded`). Nothing made for a record that pins nothing and need not.
 */
export function repin(p: MaterialRecords, entry: MaterialEntry) {
  const was = entry.pins,
    held = isHeld(p, entry)
  if (!was.length && !entry.keepsProgram && !held) return
  const now: number[] = []
  slotsPinned(p, entry, held, now)
  for (const code of now) p.pinned.set(code, (p.pinned.get(code) ?? 0) + 1)
  entry.pins = now
  unpin(p, was)
}

/** Each slot of `codes` pinned by one record less: one no record pins any longer that the session
 *  let go of meanwhile (`defersRelease`) given back, with the texture's link to it where a texture
 *  left it (`giveBack`). */
export function unpin(p: MaterialRecords, codes: readonly number[]) {
  for (const code of codes) {
    const left = p.pinned.get(code)! - 1
    if (left > 0) {
      p.pinned.set(code, left)
      continue
    }
    p.pinned.delete(code)
    if (!p.letGo.has(code)) continue
    const texture = p.letGo.get(code)
    p.letGo.delete(code)
    p.giveBack?.(code > 0 ? 'color' : 'data', Math.abs(code), texture)
  }
}

/** Whether the session's release of slot `slot` of the atlas `kind` — with `texture`'s link to it,
 *  where a texture lets go of it — waits for the records that pin it (`MaterialEntry.pins`): noted
 *  then, slot and link kept, and given back once none pins it (`unpin`). */
export function defersRelease(
  p: MaterialRecords,
  kind: 'color' | 'data',
  slot: number,
  texture?: Texture,
) {
  const code = codeOf(kind, slot)
  if (!p.pinned.has(code)) return false
  if (texture || !p.letGo.has(code)) p.letGo.set(code, texture)
  return true
}

/** Whether the session let go of slot `slot` of the atlas `kind` while a record pins it, its
 *  release deferred (`defersRelease`). */
export const releaseDeferred = (p: MaterialRecords, kind: 'color' | 'data', slot: number) =>
  p.letGo.has(codeOf(kind, slot))

/** Slot `slot` of the atlas `kind` is the session's again — worn anew, or given back by its
 *  texture's disposal —: its release deferred, if any, is not the pins' to make any longer.
 *  Whether one was (`releaseDeferred`, read as it is dropped). */
export const dropsRelease = (p: MaterialRecords, kind: 'color' | 'data', slot: number) =>
  p.letGo.delete(codeOf(kind, slot))

/** The device's resources gone: no record is held any longer, nor keeps a program worn — the
 *  refusals were the device's —, each wearer of one written at its next read — as its version
 *  says —, what waited on a hold ending asks again, and no surface released before is handed to a
 *  reader after. The slots they pinned go with the texture streamer, destroyed beside the table
 *  (`../../frame/io/drops.ts`): none is given back. */
export function dropHolds(p: MaterialRecords) {
  p.pinned.clear()
  p.letGo.clear()
  p.released.clear()
  p.deferred.clear()
  p.compiling.clear()
  for (const entry of p.accepted) {
    entry.keepsProgram = undefined
    entry.pins = []
    readAtNext(p, entry)
  }
  p.accepted.clear()
  p.rereadAccepted = false
  // Each hold ended in the order they were held, each leaving the list.
  while (p.waiting.length) {
    const entry = p.waiting[0]
    entry.pins = []
    readAtNext(p, entry)
    holdEnded(p, entry)
  }
}

/** Each wearer of `entry`'s record written at its next read, whatever its version. */
function readAtNext(p: MaterialRecords, entry: MaterialEntry) {
  for (const worn of entry.wornBy) {
    const mat = worn.deref(),
      seen = mat && p.seen.get(mat)
    if (seen) seen.version = undefined
  }
}
