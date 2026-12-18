import {
  checkedFinite,
  checkedRegion,
  componentRank,
  holdsComponent,
  spanWithin,
  terrainRefusal,
  type TerrainRegion,
} from './grid.ts'
import { rewriteRegion } from './levelMesh.ts'
import { edgesAgain, holesKept, noteWritten, touchKept, type HeldComponent } from './component.ts'
import { unload } from './frame.ts'
import { writeLayerWeights } from './layers.ts'
import { weightsMoved } from './layerTextures.ts'
import type { TerrainState } from './state.ts'
import type { TerrainSamples } from './samples.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { colliderHeightsMoved, colliderQuadsMoved } from './collision.ts'

const met = new Float64Array(4)

/** Whether `held`'s samples — its quads for `quads`, one fewer a side —, widened by `reach` on
 *  every side, meet cells `[x0, x1] × [z0, z1]` of the same kind (`spanWithin`). */
const meets = (
  state: TerrainState,
  held: HeldComponent,
  region: readonly [number, number, number, number],
  reach: number,
  quads = false,
) => spanWithin(state.data.grid, held.x, held.z, region, met, quads, reach)

/**
 * The samples `[x0, x1] × [z0, z1]` moved: each kept level of each held component that reads one —
 * its positions, or a normal up to the coarsest grid's step away (`grain`) — written again over
 * them alone, each side it collapses onto a coarser neighbour again where that side's normals reach
 * one (`edgesAgain`), then told written: the world uploads the vertices that moved, in place
 * (`../../session/world/dynamic/dynamic.ts`), nothing cut again. A level's lists still being built
 * are written again there too (`builds.ts`). A component whose own samples moved is measured again
 * before its next level is chosen.
 */
function samplesMoved(state: TerrainState, region: readonly [number, number, number, number]) {
  const { data } = state,
    { grain } = data.grid
  for (const held of state.held) {
    if (!held || !meets(state, held, region, grain)) continue
    if (meets(state, held, region, 0)) noteWritten(data, held, region)
    const { build } = held
    if (build?.kind === 'level') rewriteRegion(data, build.lists, build.place, region)
    for (const kept of held.kept) {
      if (!kept) continue
      const rewritten = rewriteRegion(data, kept.lists, kept.place, region)
      if (edgesAgain(data, kept, region) || rewritten) touchKept(kept)
    }
  }
  state.pending = true
}

/** Each component whose samples `[x0, x1] × [z0, z1]` meet — its quads, for `quads` — counts one
 *  write more, and the terrain one (`TerrainSamples.revisions`): a border sample is two
 *  components', or four. O(the components met). */
function revised(
  data: TerrainSamples,
  [x0, z0, x1, z1]: readonly [number, number, number, number],
  quads = false,
) {
  const { grain, componentsX, componentsZ } = data.grid
  const first = (at: number) => Math.max(0, quads ? Math.floor(at / grain) : ceilDiv(at, grain) - 1)
  const lastX = Math.min(componentsX - 1, Math.floor(x1 / grain)),
    lastZ = Math.min(componentsZ - 1, Math.floor(z1 / grain))
  for (let z = first(z0); z <= lastZ; z++)
    for (let x = first(x0); x <= lastX; x++) data.revisions[z * componentsX + x]++
  data.revision++
}

/** The samples a region of samples covers, as `[x0, z0, x1, z1]`. */
const spanOf = ({ x, z, width, depth }: TerrainRegion) =>
  [x, z, x + width - 1, z + depth - 1] as const

/** `heights` written over the samples of `region`, row by row along x (`Terrain.writeHeights`). */
export function writeHeights(
  state: TerrainState,
  region: TerrainRegion,
  heights: ArrayLike<number>,
) {
  const { grid, heights: own } = state.data
  checkedRegion(region, grid.samplesX, grid.samplesZ, 'heights', {
    length: heights.length,
    stride: 1,
  })
  checkedFinite(heights, 'heights')
  for (let j = 0; j < region.depth; j++)
    for (let i = 0; i < region.width; i++)
      own[(region.z + j) * grid.samplesX + region.x + i] = heights[j * region.width + i]
  const span = spanOf(region)
  revised(state.data, span)
  samplesMoved(state, span)
  for (const held of state.held)
    if (held?.collider) colliderHeightsMoved(state.data, held.collider, held.x, held.z, span)
}

/** `offsets` (x then z, a pair a sample) written over the samples of `region`
 *  (`Terrain.writeOffsets`); the terrain's first offsets make its list, zero elsewhere. */
export function writeOffsets(
  state: TerrainState,
  region: TerrainRegion,
  offsets: ArrayLike<number>,
) {
  const { data } = state,
    { grid } = data
  checkedRegion(region, grid.samplesX, grid.samplesZ, 'offsets', {
    length: offsets.length,
    stride: 2,
  })
  checkedFinite(offsets, 'offsets')
  const own = (data.offsets ??= new Float32Array(2 * grid.samplesX * grid.samplesZ))
  for (let j = 0; j < region.depth; j++)
    for (let i = 0; i < region.width; i++) {
      const at = (region.z + j) * grid.samplesX + region.x + i,
        from = j * region.width + i
      own[2 * at] = offsets[2 * from]
      own[2 * at + 1] = offsets[2 * from + 1]
    }
  samplesMoved(state, spanOf(region))
}

/**
 * `holes` written over the quads of `region`, one a quad (non-zero a hole, `Terrain.writeHoles`):
 * each kept level of each held component over them gets its triangles again — a new list the world
 * cuts anew, drawing the level as it was until its pages are resident —, is measured again, and
 * its collision's quads are holed or filled.
 */
export function writeHoles(state: TerrainState, region: TerrainRegion, holes: ArrayLike<number>) {
  const { data } = state,
    { grid } = data,
    width = grid.samplesX - 1
  checkedRegion(region, width, grid.samplesZ - 1, 'holes', { length: holes.length, stride: 1 })
  for (let j = 0; j < region.depth; j++)
    for (let i = 0; i < region.width; i++) {
      const at = (region.z + j) * width + region.x + i,
        hole = holes[j * region.width + i] ? 1 : 0
      data.holeCount += hole - data.holes[at]
      data.holes[at] = hole
    }
  // Quads (x, z) to (x + w - 1, z + d - 1) span samples up to one past them.
  const span = [region.x, region.z, region.x + region.width, region.z + region.depth] as const
  const quads = [span[0], span[1], span[2] - 1, span[3] - 1] as const
  revised(data, quads, true)
  for (const held of state.held) {
    // Its own quads alone: a neighbour sharing the border samples has none of them.
    if (!held || !meets(state, held, quads, 0, true)) continue
    noteWritten(data, held, span)
    for (const kept of held.kept) if (kept) holesKept(data, kept)
    if (held.collider) colliderQuadsMoved(data, held.collider, held.x, held.z, quads)
  }
  state.pending = true
}

/** `weights` (0 to 1) of layer `layer` written over the samples of `region`
 *  (`Terrain.writeWeights`): the textures and quad materials of each held component over them
 *  written again. */
export function writeWeights(
  state: TerrainState,
  layer: number,
  region: TerrainRegion,
  weights: ArrayLike<number>,
) {
  writeLayerWeights(state.data, layer, region, weights)
  const span = spanOf(region)
  revised(state.data, span)
  // A sample's weight weighs in the four quads about it (`dominantLayer`).
  const quads = [span[0] - 1, span[1] - 1, span[2], span[3]] as const
  for (const held of state.held) {
    if (!held || !meets(state, held, span, 0)) continue
    weightsMoved(state.data, held, span)
    if (held.collider) colliderQuadsMoved(state.data, held.collider, held.x, held.z, quads)
  }
}

/** Component `(x, z)` present or absent (`Terrain.setComponent`): an absent one is let go at
 *  once — neither drawn nor solid —, a present one loads at the next frame within its range. A
 *  change counts one write of the component and of the terrain (`TerrainSamples.revisions`): what
 *  reads its quads — the GPU's grass — reads them again. */
export function setComponent(state: TerrainState, x: number, z: number, present: boolean) {
  const { data } = state,
    { grid } = data
  if (!holdsComponent(grid, x, z)) throw terrainRefusal(`no component at ${x}, ${z}`, { x, z })
  const rank = componentRank(grid, x, z),
    flag = present ? 1 : 0
  if (data.present[rank] !== flag) {
    data.present[rank] = flag
    const { grain } = grid
    revised(data, [x * grain, z * grain, (x + 1) * grain - 1, (z + 1) * grain - 1], true)
  }
  const held = state.held[rank]
  if (!present && held) unload(state, held)
  state.pending = true
}
