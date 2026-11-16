// A band of the shading rejection's tile, alike down it, as the band tests run the shipped text
// (`staleLift.test.ts`, `restartDrop.test.ts`): a lane a column of the tile, the network's cells
// read within the band's rows, and the 16-bit program's types run in double precision.
import assert from 'node:assert/strict'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { LANE_ROWS_GUARANTEED as ROWS, REJECT_SHADING_OVERSCAN } from './rejectionNetworkWgsl.ts'
import { TILE } from './rejectionNetwork.fixture.ts'

/** The entry's rejection of the last image's history, from the histories held to each other to the
 *  measure (`holdText`, `rejectionWgsl.ts`). */
export const HOLD_REGION =
  /let boxes=minMaxPairW3\(exposedInput,exposedHistory\);[\s\S]*?let measured=measureRejection\([^;]*\);/

/** The text of `program` that `pattern` matches, its comments taken out. */
export function regionOf(program: string, pattern: RegExp) {
  const found = pattern.exec(program)
  assert.ok(found, `the entry holds ${pattern}`)
  return found[0].replace(/\/\/[^\n]*/g, '')
}

/** The 16-bit program's types, run in double precision: its text is what is compared. */
export const SIXTEEN = {
  f16: builtins.f32,
  vec2h: builtins.vec2f,
  vec3h: builtins.vec3f,
  vec4h: builtins.vec4f,
}

/** A place of the tile held within the band's rows and the tile's columns: its cell. */
export function bandCellOf(x: number, y: number, s: number) {
  const row = Math.min(Math.max(y, 0), ROWS - 1)
  const column = Math.min(Math.max(x, 0), TILE - 1)
  return s * TILE * TILE + row * TILE + column
}

/** What a band's run reads beyond the program's: `scope`, the uniform `view`, the network's cells
 *  within the band (`bandCellOf`) and the store's error left out (`guideError` none). */
export const bandReads = (scope: object, view: object) => ({
  ...scope,
  view,
  guideError: (m: number[]) => m.map(() => 0),
  networkAt: bandCellOf,
})

/** That the band's column `x` measured alike down it: each of `measures`, its rows equal. */
export function alikeDown(x: number, measures: readonly number[][]) {
  for (const rows of measures) {
    assert.ok(
      rows.every((v) => v === rows[0]),
      `column ${x}: rows alike`,
    )
  }
}

/** The band's lanes: one a column of the tile, from the band's first row. */
export const BAND_LANES = Array.from({ length: TILE }, (_, x) => ({ x, row: 0 }))

/** The columns a workgroup writes: past the tile's overscan either side. */
const FIRST = REJECT_SHADING_OVERSCAN
export const INNER = Array.from({ length: TILE - 2 * FIRST }, (_, k) => k + FIRST)
