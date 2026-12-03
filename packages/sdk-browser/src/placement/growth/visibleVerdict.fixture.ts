// THE VERDICT OF EVERY PLACEMENT, read from what the GPU cut holds (#1618): the words the camera's
// cut reads of a placement in its frame table — parked or not, its mark, the group above its root
// (`../../geometry/dag/frameTable.ts`) —, its world in the worlds' table, and the group's error and
// ball in the node table, the tables the running cut binds (`GpuSelection.cutTables`). A placement
// is drawn by itself, by the merged mesh that stands in for it, or by nothing:
//   - by itself: taken in the cut, at the world its row holds, and not giving way to the group above
//     its root (`outsideRootParent`, `../../geometry/dag/shader/rootParentWgsl.ts`);
//   - by its stand-in: it gives way — the group's error does not show, and the stand-in its row names
//     is proven drawn by the same cut (`standInDrawn`) —, and a merged mesh that holds it is drawn by
//     itself — every level
//     of a merged mesh covers its placements (its finest are theirs), so drawn, it covers them;
//   - by nothing: neither.
// THE LAW: a placement whose row is live and drawn by nothing lies outside the view's frustum, at the
// world its row holds. The scenes this model reads hold no occluder, so depth hides nothing.
import type { GpuSelection, SelectionUniforms } from '../../gpu/core/selection.ts'
import type { PlacementRows } from '../rows/rows.ts'
import {
  DRAW_DISTANCE_MARK,
  DRAW_FAR_WORD,
  DRAW_INSTANCE_MARK,
  DRAW_NEAR_WORD,
  FRAME_TABLE,
  MARK_WORD,
  PARENT_WORD,
  ROOT_PARENT_MARK,
  ROOT_WORD,
  STAND_IN_WORD,
} from '../../geometry/dag/frameTable.ts'
import { WORLD_TABLE } from '../../geometry/dag/worlds/worldTable.ts'
import { NODE_TABLE } from '../../geometry/dag/nodeTable.ts'
import { PARENT_ERROR, PARENT_SPHERE } from '../../geometry/dag/nodeLayout.ts'
import { recordWordAt } from '../../gpu/core/recordTexture.fixture.ts'
import { texelBytesOf } from '../../gpu/core/textureBytes.ts'
import { dagViewFrames } from '../../geometry/dag/oracle/math.fixture.ts'
import {
  outsideRootDrawDistance,
  outsideRootParent,
} from '../../geometry/dag/oracle/nodeVerdict.fixture.ts'
import { standInDrawn, type StandInCut } from '../../geometry/dag/oracle/predicates.fixture.ts'
import { fromF32Bits } from '../../../../math/src/float/bits.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { frustumExcludesBox } from '../../../../math/src/geometry/frustum/box.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'

/** A table as the kit's device keeps it: its extent and its words (`tests/kit/fakeDevice`). */
type Held = { width: number; height: number; words: Uint32Array }

/** A placement as the session ranks it: the row that places it, and its box in its own space. */
export type Ranked = {
  placement?: { rows: PlacementRows; index: number }
  localBox?: Float64Array
}

/** A merged mesh as the model knows it: the row that places it, and the member rows it holds. */
export type StandIn = { rows: PlacementRows; row: number; holds: ReadonlySet<number> }

export type Verdict = 'self' | 'stand-in' | 'nothing'

/** One placement drawn by nothing inside the frustum: its rank, its row, and what its words said. */
export type Missing = { rank: number; row: number; why: string }

/** Why a placement is not drawn by itself when its world in the cut is not its row's. */
export const ANOTHER_WORLD = 'drawn at another world'

/** The box of a placement that names none: the session's primitive's page (`rootPage`). */
const PAGE_BOX = Float64Array.of(-1, -1, 0, 1, 1, 0)

/** The words of the running cut's tables, as its kernels read them. */
function cutWords(cut: GpuSelection) {
  const views = cut.cutTables()?.views
  if (!views) throw new Error('the running cut binds no tables')
  const held = (view: GPUTextureView) => (view as unknown as { texture: Held }).texture
  const frames = held(views.frames),
    worlds = held(views.worlds),
    nodes = held(views.nodes)
  const floats = (t: Held) => new Float32Array(t.words.buffer, t.words.byteOffset, t.words.length)
  const worldFloats = floats(worlds),
    nodeFloats = floats(nodes)
  const nodeChannels = texelBytesOf(NODE_TABLE.format) / 4
  return {
    frame: (w: number, k: number) => frames.words[recordWordAt(FRAME_TABLE, frames, 'Row', w, k)],
    world: (w: number) => {
      const at = recordWordAt(WORLD_TABLE, worlds, 'Matrix', w)
      return worldFloats.subarray(at, at + 16)
    },
    node: (n: number, k: number) => {
      const at = recordWordAt(NODE_TABLE, nodes, 'Node', n, Math.floor(k / nodeChannels))
      return nodeFloats[at + (k % nodeChannels)]
    },
  }
}

/** `worlds` (sixteen values each) brought back to the render frame of `eye` in double precision,
 *  then rounded to single, as the kernel takes them (`cameraSelectionUniforms`). */
function renderFrame(worlds: readonly ArrayLike<number>[], eye: ArrayLike<number>) {
  const out = new Float32Array(worlds.length * 16)
  worlds.forEach((world, w) => {
    for (let k = 0; k < 16; k++)
      out[w * 16 + k] = world[k] - (k >= 12 && k < 15 ? eye[k - 12] * world[15] : 0)
  })
  return out
}

/** The world row `index` of `rows` holds. */
const rowWorld = (rows: PlacementRows, index: number) =>
  rows.matrices.subarray(index * 16, index * 16 + 16)

/**
 * Each placement's verdict under `view`, from the running `cut`'s words and the rows of `roots`
 * (the session's ranks), the merged meshes `standIns` held by the model; and the placements of
 * `members`' rows the law finds missing — drawn by nothing, live, inside the frustum at their rows'
 * world.
 */
export function judgeCut(
  cut: GpuSelection,
  roots: readonly Ranked[],
  view: SelectionUniforms,
  members: PlacementRows,
  standIns: readonly StandIn[],
) {
  const words = cutWords(cut)
  const gpuWorlds = roots.map((_, w) => words.world(w))
  // A root no row places is judged where the cut holds it: its own world, there being no other.
  const trueWorlds = roots.map((root, w) =>
    root.placement ? rowWorld(root.placement.rows, root.placement.index) : gpuWorlds[w],
  )
  const eye = view.cameraWorld
  const asDrawn = dagViewFrames(
    { worlds: renderFrame(gpuWorlds, eye), worldCount: roots.length },
    view,
  )
  const asPlaced = dagViewFrames(
    { worlds: renderFrame(trueWorlds, eye), worldCount: roots.length },
    view,
  )
  /** What the cut reads of a stand-in (`standInDrawn`): no view filter in these scenes. */
  const standInCut: StandInCut = {
    worldCount: roots.length,
    rootOf: (s) => words.frame(s, ROOT_WORD),
    scaleOf: (s) => {
      const m = gpuWorlds[s]
      return maxOf([0, 4, 8].map((c) => Math.hypot(m[c], m[c + 1], m[c + 2])))
    },
    filtered: () => false,
    outsideDistance: (s) => {
      const mark = words.frame(s, MARK_WORD)
      if ((mark & DRAW_DISTANCE_MARK) === 0) return false
      const distance = {
        min: fromF32Bits(words.frame(s, DRAW_NEAR_WORD)),
        max: fromF32Bits(words.frame(s, DRAW_FAR_WORD)),
        perInstance: (mark & DRAW_INSTANCE_MARK) !== 0,
      }
      const box = roots[s].localBox ?? PAGE_BOX
      return outsideRootDrawDistance(
        distance,
        gpuWorlds[s],
        Array.from(eye),
        box.subarray(0, 3),
        box.subarray(3),
      )
    },
  }
  /** Why placement `w` is not drawn by itself, or `''` when it is. */
  const notSelf = (w: number) => {
    const { placement } = roots[w]
    if (!placement || placement.rows.live[placement.index] !== 1) return 'its row is parked'
    if (words.frame(w, ROOT_WORD) === NO_INDEX) return 'parked in the cut'
    const world = gpuWorlds[w]
    if (!trueWorlds[w].every((v, k) => Math.fround(v) === world[k]))
      return `${ANOTHER_WORLD} (${Array.from(world.subarray(12, 15)).join(',')})`
    if ((words.frame(w, MARK_WORD) & ROOT_PARENT_MARK) === 0) return ''
    const node = words.frame(w, PARENT_WORD)
    if (node === NO_INDEX) return 'names a group no node holds'
    const sphere = [0, 1, 2, 3].map((k) => words.node(node, PARENT_SPHERE + k))
    if (!outsideRootParent(asDrawn, w, words.node(node, PARENT_ERROR), sphere)) return ''
    return standInDrawn(words.frame(w, STAND_IN_WORD), standInCut)
      ? 'gives way to the group above its root'
      : ''
  }
  const rankOf = new Map<PlacementRows, Map<number, number>>()
  roots.forEach(({ placement }, w) => {
    if (!placement) return
    const ranks = rankOf.get(placement.rows) ?? new Map<number, number>()
    rankOf.set(placement.rows, ranks.set(placement.index, w))
  })
  const whys = roots.map((_, w) => notSelf(w))
  const drawnStandIns = standIns.filter(({ rows, row }) => {
    const w = rankOf.get(rows)?.get(row)
    // Drawn by itself, at a world of some scale and within its distances: what the kernel proves.
    return (
      w !== undefined &&
      whys[w] === '' &&
      standInCut.scaleOf(w) > 0 &&
      !standInCut.outsideDistance(w)
    )
  })
  const verdicts: Verdict[] = []
  const missing: Missing[] = []
  roots.forEach(({ placement, localBox }, w) => {
    const why = whys[w]
    const covered = !!placement && drawnStandIns.some(({ holds }) => holds.has(placement.index))
    verdicts.push(!why ? 'self' : placement?.rows === members && covered ? 'stand-in' : 'nothing')
    if (verdicts[w] !== 'nothing' || placement?.rows !== members) return
    if (placement.rows.live[placement.index] !== 1) return
    const box = localBox ?? PAGE_BOX
    const planes = asPlaced.planes[w]
    if (frustumExcludesBox(planes, box[0], box[1], box[2], box[3], box[4], box[5])) return
    missing.push({ rank: w, row: placement.index, why })
  })
  return { verdicts, missing }
}
