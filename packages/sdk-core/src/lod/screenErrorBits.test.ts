// The certified screen error to the bits, on the table `screenErrorBits.json` pins: a drift of
// `clusterErrorAtDepth` fails here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clusterErrorAtDepth } from './screenErrorBound.ts'
import { f64Hex } from '../../../math/src/float/bits.fixture.ts'

const { rows } = JSON.parse(
  readFileSync(new URL('./screenErrorBits.json', import.meta.url), 'utf8'),
) as { rows: string[] }

/** A table operand: decimal, as both languages parse it, or `inf`, `nan`. */
const operand = (word: string) => (word === 'inf' ? Infinity : word === 'nan' ? NaN : Number(word))

test('the screen error of every table row has the bits the table pins', () => {
  assert.ok(rows.length > 0)
  for (const row of rows) {
    const [operands, expected] = row.split(' : ')
    const [error, stretch, lateral, depth, radius, focal, near, perspective] = operands
      .split(' ')
      .map(operand)
    let got: string
    try {
      got = f64Hex(
        clusterErrorAtDepth(error, stretch, lateral, depth, radius, focal, near, perspective),
      )
    } catch {
      got = 'invalid'
    }
    assert.equal(got, expected, row)
  }
})
