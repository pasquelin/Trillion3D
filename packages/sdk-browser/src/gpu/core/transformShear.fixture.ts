// Shared fixtures of `setWebgpuTransform` tests on shear matrices: a minimal host scene, a
// `WebgpuPagesRuntime` reduced to what `setWebgpuTransform` reads and writes, a selection root, and
// two small comparison helpers. Extracted from `transformShear.test.ts` so
// `transformFiniteTransform.test.ts` reuses them without copying.
import '../../wasm/sdkWasm.fixture.ts'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { BOX_VALUES, boxTransform } from '../../../../math/src/geometry/box.ts'
import { createWebgpuRunState } from '../../frame/backend/state/runState.ts'
import { hostWorldPlacements, type HostWorldPlacements } from '../../scene/host/world/placements.ts'
import { createShadowMobility } from '../../lighting/shadows/casters/mobility.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'

/** Two non-orthogonal axes: `y` pushes `x`. No TRS decomposition yields this matrix. */
export function cisaillee(facteur = 3, tx = 0) {
  return new Matrix4().set(1, facteur, 0, tx, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
}

export const versGpu = (m: Matrix4) => new Float32Array(m.elements)

export function proche(
  obtenu: ArrayLike<number>,
  attendu: ArrayLike<number>,
  tolerance: number,
  quoi: string,
) {
  for (let i = 0; i < attendu.length; i++)
    assert.ok(
      Math.abs(obtenu[i] - attendu[i]) <= tolerance,
      `${quoi}[${i}]: ${obtenu[i]} instead of ${attendu[i]}`,
    )
}

/** Host scene AND the engine's world-matrix index, the one a move recomputes. */
export function scene(name = 'target') {
  const source = new Object3D(),
    mesh = G.mesh()
  mesh.name = name
  source.add(mesh)
  return { source, mesh, worlds: hostWorldPlacements(source) }
}

/** A minimal selection root: what the transform reprojects and what it sends. The matrix it carries
 *  is the engine's, like every collected root. */
export function selectionRoot(mesh: Object3D, local: number[], worlds: HostWorldPlacements) {
  const localBox = Float64Array.from(local),
    worldBox = new Float64Array(BOX_VALUES),
    world = worlds.of(mesh)
  boxTransform(worldBox, 0, localBox, 0, world.elements)
  return {
    world,
    pages: [{ drawSource: { node: mesh } } as unknown as PageRec],
    worldBox,
    localBox,
  } as ClusterRoot<PageRec>
}

export function runtime(
  source: Object3D,
  roots: Array<ClusterRoot<PageRec>> = [],
  worlds: HostWorldPlacements = hostWorldPlacements(source),
) {
  const motions: Array<{ min: number[]; max: number[]; movingOnly: boolean }> = [],
    layout = {
      selectionRoots: roots,
      rootIndex: { revision: 0 },
      ranksEpoch: 0,
    },
    // Engine image state, as the runtime carries it: `setWebgpuTransform` increments the scene revision
    // there and aligns `worldsRevision`. A partial state would hide that contract.
    run = createWebgpuRunState()
  run.noOccluderHistory = false
  // The main view, drawn, and no other: the world upload tells every view's motion its moves.
  const main = {}
  const rt = {
    views: { main, active: main, persistent: [] },
    setup: { source, worlds },
    layout,
    run,
    blendState: { occlusionEpoch: 0, blendIndex: { revision: 0 } },
    // No deformation: a host write has no staleness to forget.
    vis: {},
    lights: {
      changes: {
        worldChanged: (min: number[], max: number[], movingOnly: boolean) =>
          motions.push({ min: [...min], max: [...max], movingOnly }),
      },
      mobility: createShadowMobility(),
    },
  } as unknown as WebgpuPagesRuntime
  return { rt, layout, run, motions, worlds }
}
