// The graph outputs the session's modules are made with are held at the start of the preparation (`holdGraphRasters`): those
// of the surfaces its pages wear, and those of the surfaces the scene declares that no page wears yet (`EngineContext.declared`,
// #1677). A session opened before its scene's cuts landed made its visibility raster without a declared sheet's
// `pixelDepthOffset`: its cutout slots took the stage that writes no depth, made again once the sheet joined
// (`own-depth.gpu.ts`, `offset`).
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { maskMovesDepth } from '../../materials/graph/maskProgram.ts'
import { cameraMasks } from '../../visibility/shader/maskSets.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { holdGraphRasters } from './visibility.ts'

/** A runtime whose pages wear nothing and whose scene declares a surface of `graph`. */
function runtime(graph: ReturnType<typeof material.graph>) {
  return {
    setup: { allPages: [] },
    context: {
      declared: {
        revision: 1,
        surfaces: [{ surface: { graph }, geometry: {}, blended: false, deforms: false }],
      },
    },
    vis: {},
  } as unknown as WebgpuPagesRuntime
}

test('a surface the scene declares and no page wears yet gives the rasters its depth offset from the start', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('pixelDepthOffset', g.componentMask(g.texCoord(0), 'r'))
  const rt = runtime(g)
  holdGraphRasters(rt, { limits: {} } as GPUDevice)
  assert.equal(maskMovesDepth(cameraMasks(rt.vis.rasters)), true)
})
