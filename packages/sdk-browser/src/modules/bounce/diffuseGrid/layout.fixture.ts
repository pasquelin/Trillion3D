import assert from 'node:assert/strict'
import { assertProgramAssembles } from '../../../gpu/core/wgslNames.fixture.ts'
import { entryBindingNumbers, wgslBindingNumbers } from '../../../gpu/core/wgslBindings.fixture.ts'

export const assertLayoutHoldsTable = (
  name: string,
  code: string,
  entries: readonly { binding: number }[],
  table: Readonly<Record<string, number>>,
): number[] => {
  assertProgramAssembles(code, undefined, name)
  const declared = wgslBindingNumbers(code)
  // The table names a group of consecutive bindings by its first (`field`: the global field's six).
  const FIELD_BINDINGS = 6
  const expected = Object.entries(table).flatMap(([key, binding]) =>
    key === 'field' ? Array.from({ length: FIELD_BINDINGS }, (_, at) => binding + at) : [binding],
  )
  assert.deepEqual(
    entryBindingNumbers(entries),
    expected.sort((a, b) => a - b),
    `${name}: the layout holds the table`,
  )
  return declared
}
