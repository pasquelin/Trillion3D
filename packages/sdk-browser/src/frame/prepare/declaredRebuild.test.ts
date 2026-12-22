// The rasters a session opens with hold the programs of the surfaces its scene declares and no page wears yet
// (`holdGraphRasters`, #1677). A graph that joins later makes its set aside from the surfaces the session wears
// (`followGraphRasters`, `liveSurfaces`): those declared count among them, or the set aside drops their programs, swaps in
// without them, and the objects that wear them make it again as they join — a world that never came to rest
// (`own-depth.gpu.ts`).
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { maskMovesDepth } from '../../materials/graph/maskProgram.ts'
import { graphRastersOf, NO_RASTERS, noRefusals } from '../../materials/graph/graphRasters.ts'
import { cameraMasks } from '../../visibility/shader/maskSets.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { followGraphRasters } from './lateGraphs.ts'

/** A surface whose graph wires `output`. */
function wearing(output: 'pixelDepthOffset' | 'opacityMask') {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output(output, g.componentMask(g.texCoord(0), 'r'))
  return { graph: g }
}

test('a graph that joins after the open keeps in the set aside the programs of the surfaces the scene declares', () => {
  const declared = wearing('pixelDepthOffset'),
    joining = wearing('opacityMask')
  const rt = {
    setup: { allPages: [] },
    context: {
      declared: {
        revision: 1,
        surfaces: [{ surface: declared, geometry: {}, blended: false, deforms: false }],
      },
    },
    vis: {
      rasters: graphRastersOf([declared], NO_RASTERS),
      rastersRefused: noRefusals(),
      materialTable: { holding: false, keptPrograms: [] },
      // A rebuild under way: the set aside is only made, never compiled here.
      rasterRebuild: new Promise(() => {}),
    },
    signal: new AbortController().signal,
    diag: { engineDiagnostic() {} },
  } as unknown as WebgpuPagesRuntime
  followGraphRasters(rt, {} as GPUDevice, { surfaces: [joining] })
  const aside = rt.vis.rastersAside!
  assert.ok(aside, 'a set made aside for the joining graph')
  assert.equal(maskMovesDepth(cameraMasks(aside)), true, 'the declared offset kept')
})
