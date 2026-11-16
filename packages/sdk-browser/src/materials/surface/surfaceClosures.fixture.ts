// Shared by the surface closure tests: the program of a closure tree fitted to a limit, and the checks of a shader's text.
import '../graph/compilerHeld.fixture.ts'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../graph/surfaceProgram.ts'
import { reservedNames, unbalanced, unresolvedNames } from '../../gpu/core/wgslNames.fixture.ts'

/** The program of a surface of closures, fitted to `limit`: `layers`, a mix of two slabs (one wiring a normal) over a third; `first`, the
 *  same with the mix blended from the start into the first closure; `second`, a slab over the mix, which a limit of two blends. */
export function treeProgram(limit: number, shape: 'layers' | 'first' | 'second' = 'layers') {
  const g = material.graph('surface')
  const slab = (r: number, normal = false) =>
    g.slab({
      baseColor: g.constant(r, 0, 0),
      roughness: g.constant(r / 10),
      ...(normal && { normal: g.constant(0, 0, 1) }),
    })
  const a = slab(1),
    b = slab(2, true),
    c = slab(3)
  const mix = g.horizontalMix(a, b, g.scalarParameter('mix', 0.5), shape === 'first')
  g.closures(shape === 'second' ? g.verticalLayer(c, mix) : g.verticalLayer(mix, c))
  const program = programOf({ graph: g }, undefined, limit)
  assert.ok(isProgram(program))
  return program.compiled
}

export function valid(code: string) {
  assert.deepEqual(unresolvedNames(code), [])
  assert.deepEqual(reservedNames(code), [])
  assert.equal(unbalanced(code), '')
}
