import assert from 'node:assert/strict'
import { isProgram, programOf } from './surfaceProgram.ts'

/** The program `surface`'s graph compiles to (`programOf`, its `kind` and `closures`), asserted
 *  compiled: neither refused nor absent. */
export function compiledProgram(
  surface: Parameters<typeof programOf>[0],
  kind?: Parameters<typeof programOf>[1],
  closures?: number,
) {
  const program = programOf(surface, kind, closures)
  assert.ok(isProgram(program), 'the graph compiles')
  return program
}
