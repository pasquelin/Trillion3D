import { MATERIAL_SECOND_UV } from '../../visibility/types.ts'
import { surfaceJournals } from '../../geometry/pages/surfaceWrites.ts'
import { variantPlain } from '../../geometry/pages/surfaceVariant.ts'
import type { MaterialLayers } from '../../geometry/rows/page/pageRowMaterial.ts'
import type { MaterialSurface } from './materialRecord.ts'
import { uploadMaterials } from './materialUpload.ts'
import { takeRank, writeEntry } from './materialWrite.ts'
import { readAhead, summarize, type Ahead } from './materialSummary.ts'
import {
  awaitCompiler,
  defersRelease,
  dropHolds,
  dropsRelease,
  hold,
  holdEnded,
  holdEnds,
  holdsSurface,
  holdLanded,
  isHeld,
  recordWaits,
  releaseDeferred,
  repin,
  unpin,
  writeMayHold,
  type TableClasses,
} from './materialHold.ts'
import { freeGraphBlock } from './graphRecord.ts'
import type { SurfaceProgram } from '../graph/surfaceProgram.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import { compilerAbsent } from '../graph/graphCompiler.ts'
import {
  createMaterialRecords,
  surfaceSeen,
  type MaterialEntry,
  type MaterialRecords,
  type SurfaceSeen,
} from './materialState.ts'

/**
 * THE MATERIAL TABLE: one record per surface alive (`materialRecord.ts`), in one `rgba32uint`
 * texture every pass that reads a material binds (`materialTableWgsl`) — a texture, not a storage
 * buffer, so no pass spends one of the eight storage buffers a stage is guaranteed. A page row, a
 * blend item and a shadow caster name their surface by rank (`word`), four bytes, and hold none of
 * its values: a material's edit writes its one record, and no row or item.
 *
 * A surface with an anisotropic, clear-coat or cloth lobe (`hasPhysicalLobes`) adds a lobe extension of
 * five texels, two to a record's place, which its record names (`lobes`): the surfaces without
 * one pay nothing for it.
 *
 * A record is written when its surface's version (`surfaceWritten`) or the atlases' slots
 * (`forget`) moved since, the texture only over the records that changed (`materialUpload.ts`),
 * grown on the GPU.
 * `follow` writes the records of the surfaces written since it last ran, and says whether one of
 * them changed what its rows or items read beside the record (`materialSummary.ts`): only then are
 * they written again. A write that moves a surface's rows into a resolve class not compiled yet
 * leaves its record and the rows of every surface that reads it as they were until that class
 * landed (`materialHold.ts`). An open world's surfaces come and go: the table holds none of them alive
 * (weak maps), and the rank of a surface the collector took — no page, row or item names it any
 * longer — is handed to the next surface, so the table is as tall as the surfaces alive.
 */
export function createMaterialTable() {
  const p: MaterialRecords = createMaterialRecords((entry) => release(p, entry))
  return new Table(p)
}

/** The table `createMaterialTable` makes. A class: its reads on its prototype — an object literal
 *  holding a getter is a dictionary, every read of it a lookup by name —, its calls bound to it. */
class Table {
  readonly #p: MaterialRecords
  constructor(p: MaterialRecords) {
    this.#p = p
  }
  /** The view the passes bind, none before the first upload: a new one when the table grew. */
  get view() {
    return this.#p.records?.view
  }
  /** The atlases' slots' epoch: it moves when a record's slots are to be written again (`SurfaceSeen.epoch`). */
  get epoch() {
    return this.#p.epoch
  }
  /** What the table holds of `mat` (`SurfaceSeen`): its record's rank, and what it brings to each
   *  of its rows (`row`), which a row write reads instead of its maps — written first, with its
   *  record, where its version or the atlases' slots moved since. */
  surface = (mat: MaterialSurface, layers: MaterialLayers) => {
    recordOf(this.#p, mat, layers)
    // Written by `refresh` at the latest above.
    return this.#p.seen.get(mat)!
  }
  /** The displaced surfaces' records by rank, which the tessellation binds beside the table
   *  (`displacementRecord.ts`); empty while no surface is displaced. */
  get displaced() {
    return this.#p.displaced
  }
  /** The records of the surfaces written since the last call, and of every surface after an
   *  atlas census (`forget`), written again; true when one changed what its rows or items read
   *  beside its record — their flags, their resolve class, a fact the frame derives from them —,
   *  which are then to be written again. */
  follow = (layers: MaterialLayers) => follow(this.#p, layers)
  /** The classes a value written in place moves a surface's rows into are read of `classes`: until
   *  they landed, its material's record and the rows of every surface that reads it keep what they
   *  wore (`materialHold.ts`), no frame held on their compile. */
  takeClassesBy = (classes: TableClasses) => {
    this.#p.classes = classes
  }
  /** Settles once the hold of a held record one of `surfaces` reads ended — asked again then —;
   *  none where none is: what a source joining wearing them waits on before its classes are read
   *  (`../../placement/append/classGate.ts`). */
  holdEnds = (surfaces: Iterable<object>) => holdEnds(this.#p, surfaces)
  /** Whether what follows the writes since the last `follow` is left to `followReleased`
   *  (`deferWrites`). */
  deferWrites = (layers: MaterialLayers) => deferWrites(this.#p, layers)
  /** Whether the record of `surface` is held (`holdsSurface`). */
  holds = (surface: object) => holdsSurface(this.#p, surface)
  /** Whether a record is held from a write in place (`materialHold.ts`): its wearers' rows carry
   *  the programs they wore, which a set of graph outputs made meanwhile keeps
   *  (`../../frame/prepare/lateGraphs.ts`). */
  get holding() {
    return this.#p.waiting.length > 0
  }
  /** The programs records keep worn since their hold ended on one the device refused
   *  (`acceptHold`): their wearers' rows carry them, which every set of graph outputs made after
   *  keeps (`../../frame/prepare/lateGraphs.ts`), though no surface's graph compiles to them. */
  get keptPrograms() {
    const programs: SurfaceProgram[] = []
    for (const { keepsProgram } of this.#p.accepted)
      if (keepsProgram?.program) programs.push(keepsProgram.program)
    return programs
  }
  /** Programs the device refused together were lifted (`forgetTogether`): the records that keep a
   *  program worn in place of one are read again at the next `follow`, those whose graph's program
   *  is no longer refused moving onto it as a write in place does (`materialHold.ts`). */
  rereadAccepted = () => {
    if (this.#p.accepted.size) this.#p.rereadAccepted = true
  }
  /** Whether the session's release of slot `slot` of the atlas `kind` — with `texture`'s link to
   *  it, where a texture lets go of it — waits: a record held, or keeping a program worn, pins the
   *  slot (`materialHold.ts`). Slot and link are kept meanwhile, and given back through
   *  `giveSlotsBackBy`'s function once no record pins it. */
  defersRelease = (kind: 'color' | 'data', slot: number, texture?: Texture) =>
    defersRelease(this.#p, kind, slot, texture)
  /** Whether the session let go of slot `slot` of the atlas `kind` while a record pins it
   *  (`defersRelease`). */
  releaseDeferred = (kind: 'color' | 'data', slot: number) => releaseDeferred(this.#p, kind, slot)
  /** Slot `slot` of the atlas `kind` is the session's again — worn anew, or given back by its
   *  texture's disposal —: its release deferred, if any, is no longer the pins' to make. */
  dropsRelease = (kind: 'color' | 'data', slot: number) => dropsRelease(this.#p, kind, slot)
  /** What gives back a slot whose release was deferred once no record pins it, with the texture's
   *  link to it where a texture let go of it (`defersRelease`). */
  giveSlotsBackBy = (
    giveBack: (kind: 'color' | 'data', slot: number, texture: Texture | undefined) => void,
  ) => {
    this.#p.giveBack = giveBack
  }
  /** The surfaces whose rows took the values they were held from since the last call, handed once
   *  to `reader` with `arg` — what follows them beyond the rows: the scene's revision, the shadow
   *  pages over their clusters —, then let go: the table keeps none alive and makes no set. Nothing
   *  when none did. */
  followReleased = <A>(reader: (arg: A, surfaces: ReadonlySet<object>) => void, arg: A) => {
    const { released } = this.#p
    if (!released.size) return
    try {
      reader(arg, released)
    } finally {
      released.clear()
    }
  }
  /** Whether a surface that dithers its cutout was written (`MaterialRecords.dithers`). */
  get dithers() {
    return this.#p.dithers
  }
  /** Whether a two-sided surface was written (`MaterialRecords.twoSided`). */
  get twoSided() {
    return this.#p.twoSided
  }
  /** How many times a surface's offset facts changed (`MaterialRecords.offsetEpoch`). */
  get offsetEpoch() {
    return this.#p.offsetEpoch
  }
  /** The atlases' slots moved — a census, a texture appended or released: every record is
   *  written again at the next `follow`, or at its surface's next read. */
  forget = () => {
    this.#p.epoch++
    this.#p.forgotten = true
  }
  /** The view the passes bind, its texture made or grown to hold every record, and the records
   *  written since the last call sent up — nothing sent when none was: the one call every pass
   *  makes before a group names the texture (`uploadMaterials`). */
  viewFor = (device: GPUDevice) => uploadMaterials(this.#p, device)
  /** The device's resources gone: the texture dropped, the writes no longer followed, no record
   *  held and none released kept — the records of the surfaces read after are written as their
   *  versions say. */
  dispose = () => {
    const p = this.#p
    p.records?.destroy()
    p.records = undefined
    if (p.journal) surfaceJournals.close(p.journal)
    p.journal = undefined
    dropHolds(p)
  }
}

export type MaterialTable = ReturnType<typeof createMaterialTable>

/** The word a row or an item names the record of rank `rank` by: `MATERIAL_SECOND_UV` set where its
 *  geometry is read as floats and carries a second UV set (`vertUv1`). */
export const materialWord = (rank: number, floatSecondUv: boolean) =>
  floatSecondUv ? (rank | MATERIAL_SECOND_UV) >>> 0 : rank

/** The entry of `mat`'s record — its material's, shared by its variants (`variantPlain`): their
 *  values are one —, written first from `mat` where its version or the atlas moved since. */
function recordOf(p: MaterialRecords, mat: MaterialSurface, layers: MaterialLayers) {
  const plain = variantPlain(mat)
  let entry = p.entries.get(plain)
  if (!entry) {
    entry = {
      rank: takeRank(p),
      lobes: -1,
      graph: undefined,
      epoch: -1,
      source: undefined,
      wornBy: [],
      waits: undefined,
      ended: undefined,
      keepsProgram: undefined,
      pins: [],
    }
    p.entries.set(plain, entry)
    p.surfaces[entry.rank] = new WeakRef(plain)
    p.reclaim.register(plain, entry)
  } else {
    const seen = p.seen.get(mat)
    if (seen && seen.version !== undefined && seen.version === mat.version)
      if (seen.epoch === p.epoch && entry.epoch === p.epoch) return entry
  }
  refresh(p, mat, entry, layers)
  return entry
}

/**
 * The record written again from `mat`, and whether its rows' summary moved noted for `follow` —
 * none of it while the record is held (`materialHold.ts`): it and the rows of every surface that
 * reads it keep what they wore, the classes worn drawn with the values they wore until those they
 * move into compiled, then all take the new values at once (`endHold`). A surface first read while
 * its record is held takes the values ahead into its rows, and joins once the hold ended
 * (`holdEnds`). `checked`: the hold of its record just ended, nothing more to wait on. What `mat`
 * brings to its rows is read once: what tells whether the write may hold the record
 * (`writeMayHold`), and what its rows take where it does not — a write that moves no class reads
 * no other wearer. A surface that wears a graph while the material graph's compiler is absent is
 * read as one with no graph, and written again once it arrived (`awaitCompiler`). A record that
 * keeps a program worn (`acceptHold`) is written with it while its graph's own is refused, every
 * other value taken, held while that moves its rows into a class not compiled yet; once it is not,
 * the program is let go and the write moves onto the graph's. Every write ends on the record's pins
 * taken anew (`repin`): it may have held the record, let go of the program kept, or written its
 * graph block again.
 */
function refresh(
  p: MaterialRecords,
  mat: MaterialSurface,
  entry: MaterialEntry,
  layers: MaterialLayers,
  checked = false,
) {
  let seen = p.seen.get(mat)
  const first = !seen
  awaitCompiler(p, mat, entry)
  if (!seen) {
    seen = surfaceSeen(entry.rank)
    p.seen.set(mat, seen)
    entry.wornBy.push(new WeakRef(mat))
  }
  if (mat.ditherOpacityMask === true) p.dithers = true
  if (mat.side === 'double') p.twoSided = true
  if (entry.keepsProgram && !p.classes?.refused({ surfaces: [mat] })) letProgramGo(p, entry)
  let ahead = readAhead(p.ahead, mat, layers, entry.keepsProgram)
  if (!checked && writeMayHold(p, entry, seen, ahead, first)) {
    if (recordWaits(p, entry, layers)) {
      hold(p, entry)
      if (first) {
        const read = readAhead(p.ahead, mat, layers, entry.keepsProgram)
        wear(p, seen, mat, read, false, true)
      }
      seen.version = mat.version
      seen.epoch = entry.epoch = p.epoch
      repin(p, entry)
      return
    }
    // A write that moves the rows back to classes they can draw ends the hold of every wearer.
    if (isHeld(p, entry)) return endHold(p, entry, layers)
    // The wearers were read ahead since: `mat` read again.
    ahead = readAhead(p.ahead, mat, layers, entry.keepsProgram)
  }
  const changed = writeEntry(p, mat, entry, layers)
  wear(p, seen, mat, ahead, changed, first)
  seen.version = mat.version
  seen.epoch = entry.epoch = p.epoch
  if (entry.source?.deref() !== mat) entry.source = new WeakRef(mat)
  if (p.deferred.delete(entry)) releaseWearers(p, entry)
  repin(p, entry)
}

/** The wearers of `entry`'s record handed to `followReleased`. */
function releaseWearers(p: MaterialRecords, entry: MaterialEntry) {
  for (const worn of entry.wornBy) {
    const mat = worn.deref()
    if (mat) p.released.add(mat)
  }
}

/** What `mat` brings to its rows, read ahead (`ahead`, the last read made), taken into `seen`
 *  (`summarize`): a summary moved noted for `follow`, an offset fact moved for the roots'
 *  offsets. */
function wear(
  p: MaterialRecords,
  seen: SurfaceSeen,
  mat: MaterialSurface,
  ahead: Ahead,
  changed: boolean,
  first: boolean,
) {
  const { wpo, wpoMost, graph } = seen.row
  if (summarize(seen, mat, ahead, changed, first)) p.moved = true
  // A surface that wears no offset, and wore none, is no change of the roots' offsets.
  if (
    wpo !== seen.row.wpo ||
    (seen.row.wpo !== 0 && (wpoMost !== seen.row.wpoMost || graph !== seen.row.graph))
  )
    p.offsetEpoch++
}

/** `entry`'s hold ended, every class its wearers' rows move into compiled: the record written
 *  again, and each wearer's rows with it in this one follow, each handed to `followReleased`. */
function endHold(p: MaterialRecords, entry: MaterialEntry, layers: MaterialLayers) {
  holdEnded(p, entry)
  for (const worn of entry.wornBy) {
    const mat = worn.deref()
    if (!mat) continue
    refresh(p, mat, entry, layers, true)
    p.released.add(mat)
  }
}

/** `entry`'s hold moves onto a program the rasters will never hold (`TableClasses.refused`): its
 *  wearers' rows keep the program they wore — the last graph, drawn whole —, the record to be
 *  written with it and every other value the write brought. What the hold waits on is gathered
 *  anew for that program (`recordWaits`): the classes of the program kept with the other values the
 *  write brought — vertex colours, a displacement, two sides — were never asked, those gathered
 *  being the refused program's. Whether the hold may end now: none of them still compiles; else it
 *  holds on until they landed (`holdLanded`), then ends as any hold does (`endHold`). Every write
 *  after is written with the program kept (`refresh`), until the graph's own is no longer refused:
 *  another graph written, or the marks lifted (`rereadAccepted`). */
function acceptHold(p: MaterialRecords, entry: MaterialEntry, layers: MaterialLayers) {
  // The program the record was last written for, which a hold leaves as it was (`GraphBlock`):
  // the one its wearers wore — never one a wearer first read during the hold took into its rows.
  entry.keepsProgram = { program: entry.graph?.program }
  p.accepted.add(entry)
  return !recordWaits(p, entry, layers)
}

/** `entry` no longer keeps a program worn (`acceptHold`): its writes read its graph's own. The
 *  write that let it go ends on its pins taken anew (`refresh`): the slots that program alone read
 *  are let go of once the record no longer reads them — held, its rows still do. */
function letProgramGo(p: MaterialRecords, entry: MaterialEntry) {
  entry.keepsProgram = undefined
  p.accepted.delete(entry)
}

/** The records that keep a program worn read again once the marks were lifted (`rereadAccepted`):
 *  those whose graph's program is no longer refused written as a write in place is
 *  (`rereadWearers`), held where they move into classes not compiled yet. */
function followLifted(p: MaterialRecords, layers: MaterialLayers) {
  p.rereadAccepted = false
  for (const entry of p.accepted)
    for (const worn of entry.wornBy) {
      const mat = worn.deref()
      if (!mat) continue
      if (!p.classes?.refused({ surfaces: [mat] })) rereadWearers(p, entry, layers)
      break
    }
}

/** Whether every surface written since the last `follow` would have its record held: its rows would
 *  move into a class that compiles still, and the image show none of the writes. What follows them —
 *  the scene's revision, the shadows — is then left to `followReleased`, once the record is written:
 *  at the hold's end, or at the next `follow` where the class landed before it. */
function deferWrites(p: MaterialRecords, layers: MaterialLayers) {
  if (!p.classes || !p.journal?.size) return false
  for (const mat of p.journal) {
    const entry = p.entries.get(variantPlain(mat)),
      seen = p.seen.get(mat)
    if (!entry || !seen) return false
    const ahead = readAhead(p.ahead, mat, layers, entry.keepsProgram)
    if (!writeMayHold(p, entry, seen, ahead, false) || !recordWaits(p, entry, layers)) return false
  }
  for (const mat of p.journal) p.deferred.add(p.entries.get(variantPlain(mat))!)
  return true
}

/** The written surfaces' records, every one's after a census; whether a summary moved since. Those
 *  read while the material graph's compiler was absent first, once it arrived (`followCompiled`),
 *  and those that keep a program worn once the marks were lifted (`followLifted`); then the held
 *  records, each released once nothing its wearers move into still compiles — on the program worn
 *  where they move onto a program refused (`acceptHold`, once), once the classes of that program
 *  landed —: a surface written again since is then not written twice. */
function follow(p: MaterialRecords, layers: MaterialLayers) {
  if (p.compiling.size && !compilerAbsent()) followCompiled(p, layers)
  if (p.rereadAccepted) followLifted(p, layers)
  // By index, no iterator made: a hold that ended leaves the list, the next takes its place.
  for (let at = 0; at < p.waiting.length;) {
    const entry = p.waiting[at]
    // Moved onto the program worn once (`acceptHold`): its waits, gathered for that program, are
    // then only asked whether they landed, though a wearer first read during the hold still wears
    // the refused program in its rows — the rasters never asked of it (`recordWaits`).
    const ends =
      !p.accepted.has(entry) && p.classes!.refused(entry.waits!)
        ? acceptHold(p, entry, layers)
        : holdLanded(p, entry, layers)
    if (ends) endHold(p, entry, layers)
    else at++
  }
  const journal = (p.journal ??= surfaceJournals.open())
  // A journal that heard no write is not walked: a frame with nothing written makes no iterator.
  if (journal.size) {
    for (const mat of journal) {
      const entry = p.entries.get(variantPlain(mat))
      if (entry && p.seen.get(mat)?.version !== mat.version) refresh(p, mat, entry, layers)
    }
    journal.clear()
  }
  if (p.forgotten) {
    p.forgotten = false
    for (const held of p.surfaces) {
      const plain = held?.deref(),
        entry = plain && p.entries.get(plain)
      // Written again from the surface it was last written from: the one whose values are current.
      const mat = entry && (entry.source?.deref() ?? (plain as MaterialSurface))
      if (entry && mat && entry.epoch !== p.epoch) refresh(p, mat, entry, layers)
    }
  }
  const moved = p.moved
  p.moved = false
  return moved
}

/** The surfaces read wearing a graph while the material graph's compiler was absent, written now it
 *  arrived (`awaitCompiler`), each record's wearers written again (`rereadWearers`). */
function followCompiled(p: MaterialRecords, layers: MaterialLayers) {
  for (const entry of p.compiling) rereadWearers(p, entry, layers)
  p.compiling.clear()
}

/** Each wearer of `entry`'s record written again as a write in place is: the record held where its
 *  rows move into classes not compiled yet; those whose rows took their new values at once handed
 *  to `followReleased`, as at a hold's end — the scene moved in place, the shadow pages over them
 *  cut again. A record held, or whose hold this write ended, is done with at its first wearer: the
 *  hold read every wearer and keeps them all as they wore until it ends (`endHold`), and its end
 *  wrote them all and handed them — a wearer after it written again would read every wearer again,
 *  or write it twice. */
function rereadWearers(p: MaterialRecords, entry: MaterialEntry, layers: MaterialLayers) {
  const { wornBy } = entry
  for (let at = 0; at < wornBy.length; at++) {
    const worn = wornBy[at],
      mat = worn.deref()
    if (!mat) continue
    const wasHeld = isHeld(p, entry),
      wearers = wornBy.length
    refresh(p, mat, entry, layers)
    if (wasHeld || isHeld(p, entry)) break
    p.released.add(mat)
    // The write let go of the wearers the collector took (`recordWaits`), some maybe before this
    // one: the walk goes on from where it now stands, the next wearer never skipped.
    if (wornBy.length !== wearers) at = wornBy.indexOf(worn)
  }
}

/** The places of a surface the collector took, handed out again; its record no longer waits for the
 *  material graph's compiler (`compiling`), nor keeps a program worn (`accepted`), nor pins a slot
 *  (`unpin`). */
function release(p: MaterialRecords, entry: MaterialEntry) {
  p.compiling.delete(entry)
  p.accepted.delete(entry)
  p.deferred.delete(entry)
  unpin(p, entry.pins)
  entry.pins = []
  p.freed.push(entry.rank)
  if (entry.lobes >= 0) p.lobesFreed.push(entry.lobes)
  freeGraphBlock(p, entry)
  p.surfaces[entry.rank] = undefined
}
