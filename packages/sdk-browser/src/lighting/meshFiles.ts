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

/** A cache whose meshes' distance fields and imprints a session reads: its manifest, the folder its
 *  files are read against, and the first of its block of mesh ranks in the session (`WorldRanks.model`). */
export interface MeshFile {
  readonly metadata: ClusterManifest
  readonly base: string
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

/** A cache followed: what stops its read, and what it brought once read. */
type Followed = { stop: AbortController; light?: MeshLight }

/** What a mip that could not be read answers: its field is let go before any image reads it. */
const NO_BRICKS: DistanceFieldMipData = {
  indirection: new Uint32Array(0),
  bricks: new Uint8Array(0),
}

/** `field`, a finer mip of which that cannot be read once it lights the scene is told to `lost`
 *  rather than thrown in the image that waits for it: a session never stops on a model joined. */
const guarded = (field: MeshField, lost: (error: unknown) => void): MeshField => ({
  ...field,
  mips: field.mips.map((mip) => {
    const { read } = mip
    if (!read) return mip
    return { ...mip, read: () => read().catch((error) => (lost(error), NO_BRICKS)) }
  }),
})

/** `lights`' lists end to end. The session draws one world DAG, the first of its caches' that has
 *  one (`addWorldRoots`): only the first list that holds cells gives its own. */
function merged<T extends { readonly hlodCell: boolean }>(lists: readonly (readonly T[])[]) {
  let celled = false
  return lists.flatMap((list) => {
    const cells = list.some((one) => one.hlodCell),
      kept = cells && celled ? list.filter((one) => !one.hlodCell) : list
    celled ||= cells
    return kept
  })
}

const brings = (light: MeshLight | undefined) => !!(light?.fields.length || light?.imprints.length)

/** What `held`'s caches brought so far, end to end. */
function all(held: ReadonlyMap<number, Followed>): MeshLight {
  const lights = [...held.values()].flatMap(({ light }) => light ?? [])
  return {
    fields: merged(lights.map(({ fields }) => fields)),
    imprints: merged(lights.map(({ imprints }) => imprints)),
  }
}

/** What a session reads its caches with, the signal of its life and who it says a refusal to. */
type Reader = {
  read: (file: MeshFile, signal: AbortSignal) => Promise<MeshLight>
  signal: AbortSignal | undefined
  refused: (what: string, reason: string) => void
}

/** `file` is held from now on, and read: `show` is told once it lands, and once a mip of it that
 *  cannot be read takes its light away. */
function start(
  held: Map<number, Followed>,
  file: MeshFile,
  { read, signal, refused }: Reader,
  show: () => void,
) {
  const entry: Followed = { stop: new AbortController() },
    { signal: stopped } = entry.stop
  held.set(file.offset, entry)
  const over = () => stopped.aborted || !!signal?.aborted
  const say = (error: unknown) =>
    refused(`the mesh fields and imprints of ${file.base}`, String(error))
  const lost = (error: unknown) => {
    if (over()) throw error
    if (held.get(file.offset) !== entry || !entry.light) return
    entry.light = undefined
    say(error)
    show()
  }
  const landed = (light: MeshLight) => {
    if (over()) return
    entry.light = { ...light, fields: light.fields.map((field) => guarded(field, lost)) }
    if (brings(light)) show()
  }
  void read(file, signalWith(stopped, signal)).then(landed, (error) => {
    if (!over()) say(error)
  })
}

/**
 * THE MESHES' FIELDS AND IMPRINTS OF EVERY CACHE A SESSION DRAWS. The session opens on its first
 * cache's (`opened`), which its first image waits for; every other one — a model beside it, a model
 * joined while it runs — is read beside its pages and never waited for: it is drawn as its pages
 * come, and `show` is given the scene's lists again once its files land. A cache is read once,
 * however many placements draw it. One no model draws any more is let go, its read stopped; so is
 * every read once the session's `signal` aborts. A file that cannot be read,
 * whole or a mip of it later, is said (`refused`): its meshes stay drawn, without the light they
 * would give back.
 */
export function createMeshFiles(
  opened: readonly [offset: number, light: MeshLight] | undefined,
  reader: Reader,
) {
  const held = new Map<number, Followed>()
  if (opened) held.set(opened[0], { stop: new AbortController(), light: opened[1] })
  return {
    /** The session draws `files` and no other: a new one is read, one gone let go; `show` is given
     *  the lists whenever they changed. */
    follow(files: readonly MeshFile[], show: (light: MeshLight) => void) {
      const wanted = new Set(files.map(({ offset }) => offset))
      let lost = false
      for (const [offset, entry] of held)
        if (!wanted.has(offset)) {
          // Once landed, its finer mips are read by the scene that places them, which drops them.
          if (!entry.light) entry.stop.abort(ABANDONED)
          held.delete(offset)
          lost ||= brings(entry.light)
        }
      if (lost) show(all(held))
      for (const file of files)
        if (!held.has(file.offset)) start(held, file, reader, () => show(all(held)))
    },
    /** The caches held, read or being read. */
    get count() {
      return held.size
    },
  }
}

/** The meshes' fields and imprints a session follows (`createMeshFiles`). */
export type MeshFiles = ReturnType<typeof createMeshFiles>
