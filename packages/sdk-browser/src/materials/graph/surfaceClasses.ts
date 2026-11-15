import { FEATURE_CLASS_KEYS } from '../../visibility/shader/materialClass.ts'
import { sayRefusal } from './graphSaid.ts'
import { refuseGraph } from './kept.ts'
import { lingerPipelines, releasePipelines } from '../../gpu/core/pipelineCache.ts'
import type { SurfaceProgram } from './surfaceProgram.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { clocksReadBy } from './clocks.ts'

/**
 * THE RESOLVE CLASSES OF THE GRAPHS: a surface that wears a graph is shaded by the resolve of its
 * graph's program, which a class of the features alone does not have — a class of the graphs is a
 * program over a set of features (the geometry its rows are worn on: `materialClassKey`), and takes
 * a key past those the features address (`FEATURE_CLASS_KEYS` of them). Two surfaces whose graphs
 * compile to the same text are one class, each reading its own values from its record
 * (`../table/graphRecord.ts`).
 *
 * A key is held for as long as a surface some session wears needs its class: the classes and their
 * keys are the page's, one table for every world on it, and each session's census of the surfaces
 * it wears (`visibility/passes/shadeCensus.ts`) gives the classes it uses (`releaseGraphClasses`,
 * by the session's wearer), kept until its next census or its end (`forgetGraphClassWearer`). A
 * class no session wears is let go `LET_GO` censuses after — a row written from the surface before
 * it changed may be read until then —: its key goes back to the keys to take, the sessions' sets
 * drop its pipelines at their next frame entry (`classLetGo`, `classStands`), and the device keeps
 * them a while (`lingerPipelines`), so that a shape given back or a world opened again finds them
 * made; one a session wears again is in use once more, whoever released it. Once another class
 * takes its key, what was asked for it since it was let go — by a set not pruned yet — goes with
 * it (`releasePipelines`): nothing else would let it go.
 *
 * The keys of the graphs are as many as the features' (`FEATURE_CLASS_KEYS`): the shading bins
 * are sized by the key space, a record of a fixed place in the bins' head
 * (`shadeBinsWgsl.ts`), and a class word is the bin's index in the word's low 31 bits, so the key
 * space is the one bound — the reference's bins have none but the count of its pipelines
 * (`MaxShadingBin + 1`), and a scene that wears more classes at once than there are keys is a scene
 * of tens of thousands of distinct programs at once, which no pipeline cache holds either: the
 * surface past them is named (`refuseGraph`) and drawn from its parameters.
 */
export interface GraphClass {
  readonly key: number
  /** The features the class's pipeline is compiled with (`materialClassKey`). */
  readonly features: number
  /** Its program as its pipelines read it, never the graph of the surface that first asked: a
   *  class is the page's, kept past the session of that graph, whose textures and material the
   *  graph names. */
  readonly program: Pick<SurfaceProgram, 'kind' | 'compiled' | 'id'>
  /** The census a class stopped being worn at, none while it is. */
  released?: number
}

/** A class released at a census, in the order of release: the front is the oldest. */
interface Release {
  readonly made: GraphClass
  readonly census: number
}

/** The classes by the program's text, then by features: no key is built to look one up. */
const byProgram = new Map<string, Map<number, GraphClass>>()
const classes: (GraphClass | undefined)[] = []
/** The censuses taken (`releaseGraphClasses`). */
let census = 0
/** The censuses a class stands released before it is let go: its key free to take, its pipelines
 *  dropped by the sets that hold them and kept a while by the device. */
const LET_GO = 2
/** The classes made: what a wearer's classes read of a copy is read again once one was made, or a
 *  census taken (`classesReadCopies`). */
let classesMade = 0
/** The programs named as past the keys, once each. */
const named = new Set<string>()

/** The classes released, in order, from `firstRelease`: one taken again, or whose key was taken by
 *  another class, is skipped where it comes to the front. */
const releases: Release[] = []
let firstRelease = 0

/** Whether a queued release still stands: its class is not worn again, nor its key taken. */
const standing = ({ made, census: at }: Release) =>
  made.released === at && classes[made.key - FEATURE_CLASS_KEYS] === made

/** The queue without the releases consumed or gone stale, which flips of a class leave behind. */
function compactReleases() {
  const kept = releases.slice(firstRelease).filter(standing)
  releases.length = firstRelease = 0
  appendAll(releases, kept)
}

/** The oldest class let go (`LET_GO`), whose key is the next one to take. */
function oldestReleased() {
  while (firstRelease < releases.length) {
    const front = releases[firstRelease]!
    if (!standing(front)) firstRelease++
    else return census - front.census >= LET_GO ? front.made : undefined
  }
  releases.length = firstRelease = 0
  return undefined
}

/** The words of a program past the keys. */
const PAST_THE_KEYS = `the resolve holds at most ${FEATURE_CLASS_KEYS} classes of graph programs at once: a surface past them is drawn from its parameters`

/** The program entries told they are past the keys (`pastTheKeys`). */
const toldPast = new WeakSet<SurfaceProgram>()

/** Names `program` past the keys: once with the other refused graphs for each text and features
 *  (`named`), and once to each other program entry that asks — a world's copy of the material among
 *  them (`sayRefusal`, which says each world's once). */
function pastTheKeys(program: SurfaceProgram, features: number) {
  const id = `${program.compiled.key}|${features}`
  if (!named.has(id)) {
    named.add(id)
    toldPast.add(program)
    refuseGraph(PAST_THE_KEYS, program.graph)
  } else if (!toldPast.has(program)) {
    toldPast.add(program)
    if (program.graph) sayRefusal(program.graph, PAST_THE_KEYS)
  }
}

/** The key of the class of `program` over the features `features`, made at its first ask; none
 *  once every key of the graphs is taken by classes in use (named once, and said to each program
 *  entry that asks: `pastTheKeys`). */
export function graphClassKey(program: SurfaceProgram, features: number) {
  const text = program.compiled.key
  const held = byProgram.get(text)?.get(features)
  if (held) {
    held.released = undefined
    return held.key
  }
  const reused = oldestReleased()
  const slot = reused ? reused.key - FEATURE_CLASS_KEYS : classes.length
  if (slot >= FEATURE_CLASS_KEYS) {
    pastTheKeys(program, features)
    return undefined
  }
  if (reused) {
    // The class gone: what was asked for it since it was let go (`takeCensus`) goes with it, and
    // its program no longer names it.
    releasePipelines(reused)
    const reusedText = reused.program.compiled.key
    const inner = byProgram.get(reusedText)
    inner?.delete(reused.features)
    if (!inner?.size) byProgram.delete(reusedText)
  }
  const { kind, compiled, id } = program
  const made: GraphClass = {
    key: FEATURE_CLASS_KEYS + slot,
    features,
    program: { kind, compiled, id },
  }
  const byFeatures = byProgram.get(text) ?? new Map<number, GraphClass>()
  byFeatures.set(features, made)
  byProgram.set(text, byFeatures)
  classes[slot] = made
  classesMade++
  return made.key
}

/** The class of the key `key`, none for a key of the features. */
export const graphClassOf = (key: number): GraphClass | undefined =>
  key >= FEATURE_CLASS_KEYS ? classes[key - FEATURE_CLASS_KEYS] : undefined

/** What each wearer's classes read of a copy (`classesReadCopies`): the answer, and the census and
 *  the classes made it was read at. */
type CopyReaders = { census: number; made: number; reads: boolean }
const copyReadersOf = new WeakMap<object, CopyReaders>()

/** Whether a class `wearer` — a session, by its visibility state — wore at its last census reads what
 *  a copy of a model's instances carries (`Uses.instance`): the path tracer's hits then carry a
 *  copy's words, in a session that draws copies (`../../lighting/pathTracing/frame.ts`). Another
 *  wearer's classes, and a class it let go, count for nothing. Asked every image, its classes read
 *  again only once a census was taken or a class made since. */
export function classesReadCopies(wearer: object) {
  let held = copyReadersOf.get(wearer)
  if (!held) copyReadersOf.set(wearer, (held = { census: -1, made: -1, reads: false }))
  if (held.census !== census || held.made !== classesMade) {
    held.census = census
    held.made = classesMade
    held.reads = wearsCopyReader(wornBy.get(wearer))
  }
  return held.reads
}

/** Whether a class among `keys` reads what a copy carries. */
function wearsCopyReader(keys: ReadonlySet<number> | undefined) {
  if (keys) for (const key of keys) if (readsCopy(graphClassOf(key))) return true
  return false
}

/** Whether class `made` reads what a copy carries. */
const readsCopy = (made: GraphClass | undefined) => made?.program.compiled.uses.instance === true

/** What tells the pipelines of a key apart over time: the class the key stands for now, since a key
 *  released is taken by another class; the key itself for one of the features. */
export const classIdentity = (key: number): unknown => graphClassOf(key) ?? key

/** The gate a set of class pipelines is pruned behind (`classStands`): open at its first ask, then
 *  once again for each census taken since it last opened — nothing walked while none was. */
export function censusGate() {
  let opened: number | undefined
  return () => {
    if (opened === census) return false
    opened = census
    return true
  }
}

/** Whether the class of `key` was let go: released `LET_GO` censuses ago or more, none wearing it
 *  since; never one of the features. */
function classLetGo(key: number) {
  const made = graphClassOf(key)
  return made?.released !== undefined && census - made.released >= LET_GO
}

/** Whether a set's pipeline of `key`, made under `id` (`classIdentity`), still stands: its key
 *  names the class it was made for, which was not let go — what every set of class pipelines
 *  prunes by (`../../visibility/passes/shadePipelines.ts`, the path tracer's shade). */
export const classStands = (key: number, id: unknown) =>
  classIdentity(key) === id && !classLetGo(key)

/** The texts of the programs of the graphs' classes among `keys`, into `into`: the modules a set
 *  holds by text that one of its classes still reads. */
export function programTextsOf(keys: Iterable<number>, into: Set<string>) {
  for (const key of keys) {
    const graph = graphClassOf(key)
    if (graph) into.add(graph.program.compiled.key)
  }
  return into
}

/** What `byText` holds by a program's text that `live` does not name (`programTextsOf`) let go: the
 *  modules of the programs no class of a set reads any more. */
export function keepPrograms(byText: Map<string, unknown>, live: ReadonlySet<string>) {
  for (const text of byText.keys()) if (!live.has(text)) byText.delete(text)
}

/** The keys each wearer — a session, by its visibility state — wore at its last census, by the
 *  wearer: an entry goes with its wearer, which the module never keeps. */
const wornBy = new WeakMap<object, ReadonlySet<number>>()
/** How many wearers' last censuses hold each class, by its key: what a census reads (`worn`). */
const wearers = new Map<number, number>()

/** `keys` counted once more (`by` 1) or once less (-1) among the wearers' censuses. */
function count(keys: ReadonlySet<number> | undefined, by: 1 | -1) {
  if (keys)
    for (const key of keys) {
      const left = (wearers.get(key) ?? 0) + by
      if (left > 0) wearers.set(key, left)
      else wearers.delete(key)
    }
}

/** Whether a wearer's last census holds `key`. */
const worn = (key: number) => wearers.has(key)

/** One census of every wearer's classes: a class one of them wears is in use, every other is
 *  released — let go `LET_GO` censuses later, its pipelines then kept a while by the device alone
 *  (`lingerPipelines`), once. */
function takeCensus() {
  census++
  for (const made of classes) {
    if (!made) continue
    if (worn(made.key)) made.released = undefined
    else if (made.released === undefined) {
      made.released = census
      releases.push({ made, census })
    } else if (census - made.released === LET_GO) lingerPipelines(made)
  }
  if (firstRelease * 2 > releases.length || releases.length > 2 * classes.length) compactReleases()
}

/**
 * One census of the surfaces `wearer` wears: the classes among `live` are its own from now on, and
 * stay with those another wearer wears; the others are released — let go `LET_GO` censuses later
 * (`takeCensus`). A class that was released and is worn again, or asked again (`graphClassKey`),
 * is in use once more, its pipelines found kept a while by the device.
 */
export function releaseGraphClasses(live: readonly number[], wearer: object) {
  const keys = new Set(live)
  count(wornBy.get(wearer), -1)
  count(keys, 1)
  wornBy.set(wearer, keys)
  takeCensus()
}

/** `wearer` is gone, its session given back: the classes it alone wore are released. */
export function forgetGraphClassWearer(wearer: object) {
  const keys = wornBy.get(wearer)
  if (!keys) return
  wornBy.delete(wearer)
  count(keys, -1)
  takeCensus()
}

/** What the program of the class `key` reads, none where no class is. */
const usesOfClass = (key: number) => graphClassOf(key)?.program.compiled.uses

/** The clocks the programs of the classes among `keys` read (`timeReadOf`), 0 for none: their pixels
 *  change from one image to the next where one moved (`clockMoves`). */
export const readsTime = (keys: readonly number[]) => clocksReadBy(keys, usesOfClass)
