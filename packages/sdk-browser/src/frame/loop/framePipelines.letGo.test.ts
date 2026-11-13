// A class let go (`classLetGo`) leaves a session's sets at its next frame entry, whichever world's
// census let it go (`framePipelines.ts`, `pruneLetGo`): where a set was pruned only at its own
// session's retake, a session whose census stood still held every class another world edited away.
import test from 'node:test'
import assert from 'node:assert/strict'
import { askFramePipelines } from './framePipelines.ts'
import { armed, census, classes } from './framePipelines.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf, type SurfaceProgram } from '../../materials/graph/surfaceProgram.ts'
import {
  classLetGo,
  forgetGraphClassWearer,
  graphClassKey,
  releaseGraphClasses,
} from '../../materials/graph/surfaceClasses.ts'

test('a class another world let go leaves the sets at the next frame entry, the census standing still', async () => {
  const armedRt = armed(),
    { rt } = armedRt
  const graph = material.graph('surface')
  graph.output('baseColor', graph.noise({ scale: 3.5 }))
  const program = programOf({ graph })
  assert.ok(isProgram(program))
  const key = graphClassKey(program as SurfaceProgram, 1)!
  const shadeClasses = await classes(armedRt, [5])
  Object.assign(rt.vis, { shadeCensus: census([5]), shadeClasses })
  const held = shadeClasses.of(key)
  askFramePipelines(rt)
  assert.equal(shadeClasses.of(key), held, 'standing: kept')
  // Another world's censuses alone, this one's never taken again: worn by none, let go.
  const other = {}
  for (let at = 0; at < 3; at++) releaseGraphClasses([], other)
  assert.ok(classLetGo(key))
  askFramePipelines(rt)
  assert.notEqual(shadeClasses.of(key), held, 'out of the set: made anew where asked again')
  forgetGraphClassWearer(other)
})
