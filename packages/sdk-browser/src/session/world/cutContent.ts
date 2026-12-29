import type { DrawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Sprite } from '../../../../sdk-core/src/world/object/sprite.ts'
import { sha256Hex } from '../../geometry/streaming/sha256Hex.ts'
import { served } from '../../geometry/streaming/served.ts'
import { drawnKind } from '../../../../sdk-core/src/world/geometry/drawnKind.ts'
import { packDrawn } from '../../geometry/runtime/runtimePack.ts'
import { composesWithBackground } from '../../../../sdk-core/src/world/constants/index.ts'
import { firstMaterial } from '../../../../sdk-core/src/contracts/material.ts'
import { LOAD_PRIORITY } from '../../../../sdk-core/src/contracts/loadPriority.ts'
import { appendTo } from '../../../../math/src/sequence/counts.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'

/** The fields of `material` that change the triangles a mesh draws of its geometry
 *  (`drawnTriangles`): a point's size, a face's wireframe or flat normals, a dashed line's kind. */
export const drawnOptionsOf = (material: Material) => ({
  size: material.size as number | undefined,
  wireframe: material.wireframe === true,
  flat: material.flatShading === true,
  dashed: material.kind === 'lineDashed',
})

/**
 * What decides a mesh's triangles, beside its geometry: how it reads it, the material fields
 * that turn a point into an octahedron, a face into its wireframe or its flat normals, and a
 * dashed line's kind, whose quads carry their distance along the line, and a sprite's centre,
 * which moves its quad about its origin, and whether its material is double-sided (a mesh open on one side has no inside). A line's width and its dash lengths are not among them:
 * the rasters widen its quads on screen and cut its dashes; nor a sprite's rotation, which the
 * rasters apply. Whether it blends sets the grid its pages sit on (`cutDrawnTriangles`). Two
 * meshes equal on these draw the same pages, whatever else they wear — but the waves that carry one
 * (`mesh.waves`): they move its vertices after the cut, which the error of a coarser level does not
 * hold, so a carried surface is cut on its own, with no level (`refinable`). Nor the skeleton
 * that bends it, but for its joints: its cut leaves out a weight on a joint past them, as the
 * compiler does (`DrawnDeformation.skinJoints`).
 */
export function readingOf(mesh: Mesh) {
  const material = firstMaterial(mesh.material)!
  const center = mesh instanceof Sprite ? mesh.center : undefined
  const options = {
    ...drawnOptionsOf(material),
    center: center ? ([center.x, center.y] as const) : undefined,
    skinJoints: mesh.skeleton?.bones.length,
  }
  // Drawn blended as its surface is (`materials/surface.ts`): a mode that composes with the background
  // blends whatever `transparent` says.
  const blended = material.transparent === true || composesWithBackground(material.blending)
  const doubleSided = material.side === 'double'
  const carried = !!mesh.waves
  const key = [mesh.primitive, blended, doubleSided, carried, ...Object.values(options)].join('|')
  return { key, options, blended, doubleSided, carried }
}

/** How a mesh reads its geometry (`readingOf`). */
type Way = ReturnType<typeof readingOf>

/** Drawn triangles, packed once (`packDrawn`): the digest of that buffer is their content key,
 *  and the buffer itself is what the cut is handed — then yielded, and dropped here. */
export type Content = {
  key: string
  drawn: DrawnTriangles
  blended: boolean
  doubleSided: boolean
  /** Cut with its coarser levels (`refinable`); never where waves carry it (`readingOf`). */
  levels: boolean
  packed: ArrayBuffer | null
}

/** A read of a geometry's content, shared by the meshes that read it: at its `version` once read,
 *  at its turn (`createReadTurns`), `asked`; `waiting` till then, when it reads whatever version
 *  stands. */
export type Reading = {
  version: number
  waiting: boolean
  asked: ReadTurn
  read: Promise<Content | null>
}

/** Whether the run-time cut builds coarser levels of a resource: opaque faces that do not deform
 *  (`geometry-rust/src/runtime.rs`, `cut`) and that no wave carries (`readingOf`). */
const refinable = (drawn: DrawnTriangles, blended: boolean, carried: boolean) =>
  !carried && !blended && !drawn.deformation && drawnKind(drawn) === 'faces'

/** The content of `drawn`, read as `readingOf` says. Its packing and the copy its digest makes run
 *  in the call (`sha256Hex`: `crypto.subtle` copies on the calling thread); the digest settles
 *  after. */
export async function readContent(
  drawn: DrawnTriangles,
  { blended, doubleSided, carried }: Pick<Way, 'blended' | 'doubleSided' | 'carried'>,
): Promise<Content> {
  // Packed as it is cut: with its levels where it has some, once (`cuts.ts`, `resourceOf`).
  const levels = refinable(drawn, blended, carried)
  const packed = packDrawn(drawn, blended, levels)
  // A kind that is not faces shares no resource with the same bytes read as faces.
  const kind = drawnKind(drawn)
  return {
    key:
      (doubleSided ? '2:' : '') +
      (carried ? 'waves:' : '') +
      (kind === 'faces' ? '' : `${kind}:`) +
      (await sha256Hex(packed)),
    drawn,
    blended,
    doubleSided,
    levels,
    packed,
  }
}

/** Corners past which a read passes before the shorter ones (`createReadTurns`). */
const LONG_READ = 3 * 4096

/**
 * The turns of a world's fresh reads (`cuts.ts`, `resourceFor`), over the main thread: each read's
 * own work — its triangles read, packed and copied for their digest — runs once a slice of the
 * clock served work spends admits it (`served.turn`, `createServedTurns`), the next read asked only
 * once that work is through, so the clock has counted it. A burst of hundreds of contents spreads
 * so over the tasks the budget allows, never one long task; asked all at once, every turn would
 * pass at the slice's start. What a read awaits after its work — its digest — holds no turn.
 *
 * They pass by load priority (`ReadTurn.priority`), then those of `LONG_READ` corners and more
 * first, each kind in the order asked: their cut takes the workers longest, which had none to make
 * while a scene's hundreds of small ones were read before them, its first image waiting for the
 * last of the long ones (#1606).
 */
export function createReadTurns() {
  const waiting = new Map<number, ReadTurn[]>(),
    starts = new Map<ReadTurn, () => void>()
  let passing = false
  const pass = async () => {
    if (passing) return
    passing = true
    while (starts.size) {
      await served.turn()
      const rank = minOf(waiting.keys()),
        turns = waiting.get(rank)!,
        turn = turns.shift()!
      if (!turns.length) waiting.delete(rank)
      // None for a turn moved forward since (`sooner`), passed there.
      starts.get(turn)?.()
      starts.delete(turn)
    }
    waiting.clear()
    passing = false
  }
  const file = (turn: ReadTurn) => {
    const { priority = LOAD_PRIORITY.normal, corners = 0 } = turn
    appendTo(waiting, 2 * priority + (corners >= LONG_READ ? 0 : 1), turn)
  }
  return {
    /** What `work` returns, run at `turn`. */
    read<T>(work: () => T | PromiseLike<T>, turn: ReadTurn = {}) {
      // Settled by what the work returns, which no later turn waits for.
      const read = new Promise<T>((resolve) => {
        starts.set(turn, () => resolve(boxed(work)))
        file(turn)
      })
      void pass()
      return read
    },
    /** `turn`, still waiting, passes at `priority` where that is sooner: a mesh that loads before the
     *  one that asked shares its read. */
    sooner(turn: ReadTurn, priority: number) {
      if (!starts.has(turn) || priority >= (turn.priority ?? LOAD_PRIORITY.normal)) return
      turn.priority = priority
      file(turn)
    },
  }
}
export type ReadTurn = { priority?: number; corners?: number }

/** What `work` returns, or its throw as a rejection. */
const boxed = async <T>(work: () => T | PromiseLike<T>) => work()
