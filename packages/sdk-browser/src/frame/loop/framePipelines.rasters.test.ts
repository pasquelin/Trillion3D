// The modules that hold the session's cutouts and offsets are made again once a graph joins
// (`../prepare/lateGraphs.ts`), over the programs its surfaces wear alone: one a record let go for
// good wore — a graph edited away — is left out then, and a program that leaves makes no module
// again by itself, no frame held for it. Where the set only grew: the visibility and shadow
// rasters held every cutout and offset a page ever edited.
import test from 'node:test'
import assert from 'node:assert/strict'
import { askFramePipelines } from './framePipelines.ts'
import { armed, census, classes } from './framePipelines.fixture.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { wornWhileJoining } from '../prepare/lateGraphs.ts'

/** A surface graph cut in `stripes` stripes along its first texture axis: a program of its own. */
function cutOut(stripes: number) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output(
    'opacityMask',
    g.frac(g.multiply(g.componentMask(g.texCoord(0), 'r'), g.constant(stripes))),
  )
  return g
}

test('a graph that joins makes the modules again over the programs worn alone, one edited away left out', async () => {
  const armedRt = armed(),
    { rt } = armedRt
  // The rebuild is said (`material-graph-rasters-late`).
  Object.assign(rt.diag, { engineDiagnostic() {} })
  const scene = census([5])
  const gone = cutOut(2),
    fresh = cutOut(3)
  // The graph edited away, held since the open; its record let go for good.
  const left = { material: { graph: gone }, left: true } as unknown as PageRec
  Object.assign(rt.setup, { allPages: [left] })
  Object.assign(rt.vis, {
    shadeCensus: scene,
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([{ graph: gone }]),
    visBindGroupLayout: {},
  })
  const held = rt.vis.rasters
  scene.moved()
  askFramePipelines(rt)
  assert.equal(rt.vis.rasters, held, 'a program that leaves makes no module again by itself')
  assert.equal(rt.vis.rasterRebuild, undefined, 'and holds no frame')
  scene.surfaces.push({ graph: fresh })
  scene.moved()
  askFramePipelines(rt)
  assert.deepEqual(
    rt.vis.rasters.pixelPrograms,
    graphRastersOf([{ graph: fresh }]).pixelPrograms,
    'the joined program alone: the one edited away left out',
  )
  for (let round = 0; round < 20 && rt.vis.rasterRebuild; round++) await armedRt.land()
  assert.equal(rt.vis.rasterRebuild, undefined)
})

// A source whose join is on its way wears its programs before the catalogue holds its records
// (`wornWhileJoining`): a rebuild another graph's join asks meanwhile keeps them.
test('a rebuild another graph asks keeps the programs of a join on its way', async () => {
  const armedRt = armed(),
    { rt } = armedRt
  // The rebuild is said (`material-graph-rasters-late`).
  Object.assign(rt.diag, { engineDiagnostic() {} })
  const scene = census([5])
  const coming = cutOut(4),
    fresh = cutOut(5)
  Object.assign(rt.vis, {
    shadeCensus: scene,
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([{ graph: coming }]),
    visBindGroupLayout: {},
  })
  const worn = wornWhileJoining(rt, [{ material: { graph: coming } } as unknown as PageRec])
  scene.surfaces.push({ graph: fresh })
  scene.moved()
  askFramePipelines(rt)
  const both = graphRastersOf([{ graph: coming }, { graph: fresh }])
  assert.deepEqual(rt.vis.rasters.pixelPrograms, both.pixelPrograms, 'the coming one kept')
  for (let round = 0; round < 20 && rt.vis.rasterRebuild; round++) await armedRt.land()
  worn()
  assert.equal(rt.vis.rasterRebuild, undefined)
})
