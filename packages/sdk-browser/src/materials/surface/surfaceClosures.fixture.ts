// Shared by the surface closure tests: the program of a closure tree fitted to a limit, and the checks of a shader's text.
import '../graph/compilerHeld.fixture.ts'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../graph/surfaceProgram.ts'
import { slabOf } from '../graph/tinted.fixture.ts'
import { reservedNames, unbalanced, unresolvedNames } from '../../gpu/core/wgslNames.fixture.ts'

/** The program of a surface of closures, fitted to `limit`: `layers`, a mix of two slabs (one wiring a normal) over a third; `first`, the
 *  same with the mix blended from the start into the first closure; `second`, a slab over the mix, which a limit of two blends. */
export function treeProgram(limit: number, shape: 'layers' | 'first' | 'second' = 'layers') {
  const g = material.graph('surface')
  const a = slabOf(g, 1),
    b = slabOf(g, 2, true),
    c = slabOf(g, 3)
  const mix = g.horizontalMix(a, b, g.scalarParameter('mix', 0.5), shape === 'first')
  g.closures(shape === 'second' ? g.verticalLayer(c, mix) : g.verticalLayer(mix, c))
  const program = programOf({ graph: g }, undefined, limit)
  assert.ok(isProgram(program))
  return program.compiled
}

/** The program of a red slab of green emission and a green one of blue emission, mixed a quarter
 *  of the way: two closures each emitting. */
export function emittingMix() {
  const g = material.graph('surface')
  const lit = g.slab({ baseColor: g.constant(1, 0, 0), emissive: g.constant(0, 2, 0) })
  const dark = g.slab({ baseColor: g.constant(0, 1, 0), emissive: g.constant(0, 0, 3) })
  g.closures(g.horizontalMix(lit, dark, 0.25))
  const program = programOf({ graph: g }, undefined, 8)
  assert.ok(isProgram(program))
  return program.compiled
}

export function valid(code: string) {
  assert.deepEqual(unresolvedNames(code), [])
  assert.deepEqual(reservedNames(code), [])
  assert.equal(unbalanced(code), '')
}
