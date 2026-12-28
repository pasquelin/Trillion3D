import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'
import type {
  DistanceFieldMipData,
  MeshField,
} from '../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { MeshImprints } from '../../../sdk-core/src/lighting/meshImprintsFile.ts'
import { ABANDONED } from '../../../sdk-core/src/runtime/abandoned.ts'
import { signalWith } from '../../../sdk-core/src/runtime/followSignal.ts'
import { unmetered } from '../geometry/cluster/byteMeter.ts'
import type { ReadRange } from '../geometry/cluster/ranged.ts'
import { readDistanceFields } from './distanceField/fieldsLoad.ts'
import { readMeshImprints } from './surfaceAtlas/imprintsLoad.ts'

/** A cache whose meshes' distance fields and imprints a session reads. Its meshes hold a block of
 *  ranks in the session (`WorldRanks.model`). */
export interface MeshFile {
  /** The cache's manifest. */
  readonly metadata: ClusterManifest
  /** The folder the cache's files are read against. */
  readonly base: string
  /** The first of the cache's mesh ranks in the session. */
  readonly offset: number
}

/** What a cache's meshes bring to the scene's light: a distance field and imprints each. */
export interface MeshLight {
  readonly fields: readonly MeshField[]
  readonly imprints: readonly MeshImprints[]
}

/** `file`'s two sidecars, read side by side, their meshes at their ranks in the session: a cell of
 *  the world DAG keeps its own, which no block of mesh ranks moves. */
export async function readMeshLight(
  { metadata, base, offset }: MeshFile,
  signal: AbortSignal | undefined,
  readRange: ReadRange,
): Promise<MeshLight> {
  const [fields = [], imprints = []] = await Promise.all([
    readDistanceFields(metadata, base, signal, unmetered, readRange),
    readMeshImprints(metadata, base, signal, unmetered),
  ])
  const ranked = <T extends MeshField | MeshImprints>(list: readonly T[]) =>
    offset ? list.map((one) => (one.hlodCell ? one : { ...one, mesh: one.mesh + offset })) : list
  return { fields: ranked(fields), imprints: ranked(imprints) }
}

/** A cache followed: the folder it is read from, what stops its read, whether that read ended, and
 *  what it brings the scene: nothing before, nor once a mip of it was lost. */
type Followed = { base: string; stop: AbortController; landed?: boolean; light?: MeshLight }

/** What a mip that could not be read answers, once the scene let its field go. */
const NO_BRICKS: DistanceFieldMipData = {
  indirection: new Uint32Array(0),
  bricks: new Uint8Array(0),
}

/** `field`, a finer mip of which that cannot be read once it lights the scene is told to `lost`
 *  rather than thrown in the image that waits for it: a session never stops on a model's light. */
const guarded = (
  field: MeshField,
  lost: (error: unknown) => Promise<DistanceFieldMipData>,
): MeshField => ({
  ...field,
  mips: field.mips.map((mip) => {
    const { read } = mip
    if (!read) return mip
    return { ...mip, read: () => read().catch(lost) }
  }),
})

const brings = (light: MeshLight | undefined) => !!(light?.fields.length || light?.imprints.length)

/** What `held`'s caches brought so far, end to end. The session draws one world DAG, that of the
 *  cache at `world`: its cells alone light the scene, whatever order the files landed in. */
function all(held: ReadonlyMap<number, Followed>, world: string | undefined): MeshLight {
  const caches = [...held.values()],
    far = caches.find(({ base, light }) => brings(light) && base === world)
  const drawn = <T extends MeshField | MeshImprints>(of: (light: MeshLight) => readonly T[]) =>
    caches.flatMap((cache) => {
      const list = cache.light ? of(cache.light) : []
      return cache === far ? list : list.filter((one) => !one.hlodCell)
    })
  return { fields: drawn(({ fields }) => fields), imprints: drawn(({ imprints }) => imprints) }
}

/** What a session reads its caches with, and who it says a refusal to. */
type Reader = {
  read: (file: MeshFile, signal: AbortSignal) => Promise<MeshLight>
  refused: (what: string, reason: string) => void
}

/** The caches a session holds by rank, and the engine that draws them: its close, how it is asked an
 *  image; whether what they bring moved since the last `take`, the world DAG drawn then, and who
 *  waits for the next one. */
type State = Reader & {
  held: Map<number, Followed>
  closed?: AbortSignal
  changed: () => void
  stale: boolean
  drawn?: string
  waiting: (() => void)[]
}

const moved = (state: State) => {
  state.stale = true
  state.changed()
}

const say = (state: State, { base }: Followed, error: unknown) =>
  state.refused(`the mesh fields and imprints of ${base}`, String(error))

/** `entry`, held at `offset`, brings `light` from now on, until a mip of it is refused. */
function land(state: State, offset: number, entry: Followed, light: MeshLight) {
  const lost = async (error: unknown) => {
    if (state.closed?.aborted) throw error
    if (state.held.get(offset) === entry && entry.light) {
      entry.light = undefined
      say(state, entry, error)
      moved(state)
    }
    // Until the scene lets the field go, images may still ask for its mips: this one is not there.
    if (state.stale) await new Promise<void>((taken) => state.waiting.push(taken))
    return NO_BRICKS
  }
  entry.landed = true
  entry.light = { ...light, fields: light.fields.map((field) => guarded(field, lost)) }
  if (brings(light)) moved(state)
}

/** `file` is held from now on, and read. */
function start(state: State, file: MeshFile) {
  const { offset, base } = file,
    entry: Followed = { base, stop: new AbortController() },
    { signal } = entry.stop
  const over = () => signal.aborted || !!state.closed?.aborted
  state.held.set(offset, entry)
  void state.read(file, signalWith(signal, state.closed)).then(
    (light) => void (over() || land(state, offset, entry, light)),
    (error) => void (over() || say(state, entry, error)),
  )
}

/**
 * THE MESHES' FIELDS AND IMPRINTS OF EVERY CACHE A SESSION DRAWS. The session opens on its first
 * cache's (`opened`), which its first image waits for; every other one — a model beside it, a model
 * joined while it runs — is read beside its pages and never waited for: it is drawn as its pages
 * come, and the first image after its files land takes the scene's lists again (`take`), once for
 * all that landed since the image before. A cache is read once, however many placements draw it.
 * One no model draws any more is let go, its read stopped; so is every read once the engine closes
 * (`bind`). A file that cannot be read, whole or a mip of it later, is said (`refused`): its meshes
 * stay drawn, without the light they would give back.
 */
export function createMeshFiles(
  opened: readonly [file: Pick<MeshFile, 'base' | 'offset'>, light: MeshLight],
  reader: Reader,
) {
  const held = new Map<number, Followed>()
  const state: State = { ...reader, held, changed: () => {}, stale: true, waiting: [] }
  const [{ base, offset }, light] = opened,
    first: Followed = { base, stop: new AbortController() }
  held.set(offset, first)
  land(state, offset, first, light)
  return {
    /** The engine drawing the scene: `signal` aborts as it closes, `changed` asks it an image. */
    bind: (signal: AbortSignal, changed: () => void) =>
      void Object.assign(state, { closed: signal, changed }),
    /** The session draws `files` and no other: a new one is read, one gone let go. */
    follow(files: readonly MeshFile[]) {
      const wanted = new Set(files.map((file) => file.offset))
      for (const [rank, entry] of held)
        if (!wanted.has(rank)) {
          // Once landed, its finer mips are read by the scene that places them, which drops them.
          if (!entry.landed) entry.stop.abort(ABANDONED)
          held.delete(rank)
          if (brings(entry.light)) moved(state)
        }
      for (const file of files) if (!held.has(file.offset)) start(state, file)
    },
    /** What lights the scene, the world DAG it draws read from `world`; none where that is what the
     *  last call gave. */
    take(world: string | undefined) {
      if (!state.stale && world === state.drawn) return undefined
      state.stale = false
      state.drawn = world
      for (const taken of state.waiting.splice(0)) taken()
      return all(held, world)
    },
    /** The caches held, read or being read. */
    get count() {
      return held.size
    },
  }
}

/** The meshes' fields and imprints a session follows (`createMeshFiles`). */
export type MeshFiles = ReturnType<typeof createMeshFiles>
