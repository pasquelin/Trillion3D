import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { NO_STAND_IN, readingHolds, type BoxHolds, type MeshStandIn } from './readingHolds.ts'
import type { WorldRuntimeParts } from './runtimeParts.ts'

/** The rounds of a pass past the one under way at the first ask that may still hold the first
 *  image (`contentsArriving`): a pass that never runs dry of new meshes ahead holds it no longer. */
const LATER_ROUNDS_HELD = 3

/**
 * Whether the world's scene still has content on its way to its session, as it stood when the
 * session first asked (`EngineContext.arriving`, read once the rest of its view loaded): the round
 * of its resolution then under way — a mesh's cut —, then the seat of what that round and the
 * changes before it landed (`seatWanted`), then what that seat and those before it handed to the
 * session and is not taken or refused yet (`contents.joining`): a batch whose classes still
 * compile, a model, a variant. A terrain made while the session opened, whose material's program
 * compiles seconds, is in its first image, never the sky's ground where it will stand.
 * While a pass runs, the rounds up to `LATER_ROUNDS_HELD` past that one hold too, for the meshes
 * they read for the first time since the first ask and those asked for the next round never read
 * since (`contents.toRead`): a terrain whose components were asked as the first round ran
 * (a-meadow-in-the-wind, #1677: 9 meshes behind, then ~1800 with 604 in band 1). Such a mesh, once
 * landed, holds till the seat that takes it and the joins then in flight are through — where the
 * view's test keeps it: the meadow's meshes behind hold nothing. The marks of what each round
 * read are the same for every call, whatever its test, so that each call of a frame answers as one
 * would. What is asked past those rounds, or a mesh read again, is not waited for: a scene that
 * changes at every frame — a page writing a mesh's geometry each frame, a resolution that never
 * runs dry, joins that follow one another — holds the first image a bounded count of rounds, one
 * seat and the joins then in flight, never forever. Never a model still loading over the network:
 * the indicator says that one, and the image the scene holds is shown meanwhile. Given the view's
 * test `holds` (`BoxHolds`), a round waits only for the meshes it still reads in the view's band 1,
 * or whose box is not known: those beside, behind or out of the view land after the first image,
 * which never held them. `standIn` tells the error, in the mesh's units, of the coarse version a
 * mesh still cut is drawn by meanwhile, none by default (`NO_STAND_IN`): `readingHolds` weighs it.
 * One answer per session: each opening asks its own.
 *  @internal */
export function contentsArriving(
  { state, resolves, contents }: WorldRuntimeParts,
  standIn: MeshStandIn = NO_STAND_IN,
) {
  const marks = new ArrivalMarks(state, contents)
  // The seat and joins the first image waits for, read at the first call past the reads.
  const first: Joins = { seat: -1, joined: undefined }
  /** Whether a later round of the pass reads, or asks for the next, a mesh new to it that holds. */
  const laterHolds = (holds?: BoxHolds) =>
    marks.inWindow() &&
    (readingHolds(contents.reading ?? EMPTY, holds, standIn, marks.fresh) ||
      readingHolds(contents.toRead ?? EMPTY, holds, standIn, marks.unread))
  /** Whether a mesh new to a later round, landed, that `holds` keeps waits for its seat or joins. */
  const landedHolds = (holds?: BoxHolds) =>
    marks.landed.some((group) => readingHolds(group.meshes, holds, standIn))
  return (holds?: BoxHolds) => {
    marks.take(Boolean(resolves.running))
    // The round under way ended, or its pass did, by a throw too; till then, only the meshes it
    // still reads that the view's band 1 holds, or whose box is not known (`readingHolds`).
    if (resolves.running) {
      if (state.rounds < marks.round && readingHolds(contents.reading, holds, standIn)) return true
      if (laterHolds(holds)) return true
    }
    if (landedHolds(holds)) return true
    if (first.seat < 0) first.seat = marks.nextSeat()
    return state.seats < first.seat || !marks.joinsThrough(first)
  }
}

/** What `contentsArriving` marks of a world's resolution, the same for every call whatever its view
 *  test: the round each mesh was first seen read in, the meshes new to a later round, and those
 *  landed, by the seat that takes them. */
class ArrivalMarks {
  /** The round under way at the first ask, or the next if a pass runs; -1 till then. */
  round = -1
  // The round each mesh was first seen read in since the first ask: one read again holds no more.
  readonly firstRead = new WeakMap<Mesh, number>()
  // The meshes new to a later round of the pass, still read or asked for the next round; and those
  // landed, by the seat that takes them and the joins then in flight (`Landed`), till both are
  // through.
  readonly readLater = new Set<Mesh>()
  readonly landed: Landed[] = []
  // The count of changes of the lists last marked (`contents.listed`), and the round: a call that
  // finds them unchanged marks nothing again. None counted (`undefined`), each call marks them.
  readonly last = { rounds: -1, listed: undefined as number | undefined }
  readonly state: WorldRuntimeParts['state']
  readonly contents: WorldRuntimeParts['contents']
  constructor(state: WorldRuntimeParts['state'], contents: WorldRuntimeParts['contents']) {
    this.state = state
    this.contents = contents
  }
  /** The marks taken for this call: the round fixed at the first ask, then marked and settled. */
  take(running: boolean) {
    if (this.round < 0) this.round = this.state.rounds + (running ? 1 : 0)
    this.mark()
    this.settle()
  }
  /** Whether the round under way is one of those held past the first ask's. */
  inWindow() {
    return this.state.rounds < this.round + LATER_ROUNDS_HELD
  }
  /** Whether `mesh` was first seen read in the round under way. */
  readonly fresh = (mesh: Mesh) => this.firstRead.get(mesh) === this.state.rounds
  /** Whether `mesh` was never seen read since the first ask. */
  readonly unread = (mesh: Mesh) => !this.firstRead.has(mesh)
  /** Every mesh the round reads marked with the round it was first seen read in; the meshes new to
   *  a later round, read or asked never read, kept — one asked may be read and land between two
   *  calls —; and those in neither list since, landed, filed by their seat. Whatever view test is
   *  asked after: every call reads the same marks. */
  mark() {
    const { state, contents, last, firstRead, readLater } = this
    const listed = contents.listed
    if (listed !== undefined && last.listed === listed && last.rounds === state.rounds) return
    Object.assign(last, { rounds: state.rounds, listed })
    const reading = contents.reading ?? EMPTY,
      toRead = contents.toRead ?? EMPTY
    const window = this.inWindow(),
      later = state.rounds >= this.round && window
    for (const mesh of reading)
      if (!firstRead.has(mesh)) {
        firstRead.set(mesh, state.rounds)
        if (later) readLater.add(mesh)
      }
    // What is asked is read by a later round.
    if (window) for (const mesh of toRead) if (this.unread(mesh)) readLater.add(mesh)
    let seated: Landed | undefined
    for (const mesh of readLater)
      if (!reading.has(mesh) && !toRead.has(mesh)) {
        readLater.delete(mesh)
        seated ??= this.landedBy(this.nextSeat())
        seated.meshes.add(mesh)
      }
  }
  /** The seat that takes what lands now: the one asked, or the next one. */
  nextSeat() {
    return this.state.seats + (this.state.seatWanted ? 1 : 0)
  }
  /** Whether the joins in flight once `group`'s seat was taken are through (`contents.joining`),
   *  read at the first call that asks. */
  joinsThrough(group: Joins) {
    if (group.joined === undefined) {
      const joining = this.contents.joining
      group.joined = !joining
      void joining?.then(() => (group.joined = true))
    }
    return group.joined
  }
  /** The meshes landed that the seat `at` takes, filed once (`landed`). */
  landedBy(at: number) {
    const found = this.landed.find((group) => group.seat === at)
    if (found) return found
    const group: Landed = { seat: at, joined: undefined, meshes: new Set() }
    this.landed.push(group)
    return group
  }
  /** The groups landed whose seat and joins are through let go; the joins of each seat taken
   *  read as it is (`contents.joining`). Whatever view test is asked. */
  settle() {
    const { landed } = this
    for (let at = landed.length - 1; at >= 0; at--) {
      const group = landed[at]
      if (this.state.seats >= group.seat && this.joinsThrough(group)) landed.splice(at, 1)
    }
  }
}

/** A seat waited for (`contentsArriving`), and whether the joins in flight once it was taken are
 *  through; undefined till a call asks. */
type Joins = { seat: number; joined: boolean | undefined }

/** Meshes new to a later round of a pass that landed (`contentsArriving`), by the seat that takes
 *  them and its joins. */
type Landed = Joins & { readonly seat: number; meshes: Set<Mesh> }

/** No mesh: what a list absent reads as past the first round (`contentsArriving`). */
const EMPTY: ReadonlySet<Mesh> = new Set()

/** What a world tells the session it opens is still on its way (`contentsArriving`), weighing the
 *  stand-in each mesh still cut shows meanwhile (`cuts.standIn`, the coarse version of a large
 *  static surface): a mesh ahead past where its stand-in strays by a pixel holds no first image. */
export const worldArriving = (parts: WorldRuntimeParts) =>
  contentsArriving(parts, parts.contents.cuts.standIn)
