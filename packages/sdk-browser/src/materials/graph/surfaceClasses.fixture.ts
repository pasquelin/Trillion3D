// A graph class the proofs of a let-go share (`surfaceClasses.ts`): the class of a program of its
// own, worn by a world of the test's, then let go as a class no world wears is.
import './compilerHeld.fixture.ts'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf, type SurfaceProgram } from './surfaceProgram.ts'
import {
  classIdentity,
  classStands,
  forgetGraphClassWearer,
  graphClassKey,
  releaseGraphClasses,
} from './surfaceClasses.ts'

/** The key of the class of a graph of its own text — a noise of `scale` — over the features of key
 *  1, and a world of its own: `wear` takes a census of that world wearing it, `letGo` the censuses
 *  of it wearing none that let the class go, its key standing for it no more (`classStands`), `done` forgets the world. */
export function letGoClass(scale: number) {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.noise({ scale }))
  const program = programOf({ graph })
  assert.ok(isProgram(program))
  const key = graphClassKey(program as SurfaceProgram, 1)!
  const wearer = {}
  return {
    key,
    wear: () => releaseGraphClasses([key], wearer),
    letGo() {
      for (let at = 0; at < 3; at++) releaseGraphClasses([], wearer)
      assert.ok(!classStands(key, classIdentity(key)), 'let go')
    },
    done: () => forgetGraphClassWearer(wearer),
  }
}
