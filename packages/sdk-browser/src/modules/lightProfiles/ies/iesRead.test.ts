// The reader of an IES file in the page (`iesRead.ts`, `iesGrid.ts`, `iesCode.ts`) by the compiler's rules: the cases of the
// compiler's own tests (`asset-compiler-rust/src/light_profile/tests.rs`), read the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fromHalf } from '../../../../../math/src/float/half.ts'
import { PROFILE_SIDE } from '../profileCodec.ts'
import { profileTexels } from './iesGrid.ts'
import { parseIes } from './iesRead.ts'
import { readLightProfile } from './iesCode.ts'

/** A one-plane profile: three vertical angles, one horizontal, candela 100, 50, 0 times the file's multiplier 2. */
const SMALL =
  'IESNA:LM-63-2002\n[TEST] sample\nTILT=NONE\n1 1000 2 3 1 1 2 0 0 0 1 1 100\n0 90 180\n0\n100 50 0\nEND\n'

const bytes = (text: string) => new TextEncoder().encode(text)
const texel = (texels: Uint16Array, row: number, column: number) =>
  fromHalf(texels[row * PROFILE_SIDE + column])

test('a small file reads its grid and its greatest candela', () => {
  const p = parseIes(bytes(SMALL))
  assert.deepEqual([...p.vAngles], [0, 90, 180])
  assert.deepEqual([...p.hAngles], [0])
  assert.deepEqual([...p.candela], [200, 100, 0])
  assert.deepEqual([p.maxCandela, p.typeA], [200, false])
  assert.equal(readLightProfile(bytes(SMALL)).brightness, 200)
})

test('the texture is the candela over the greatest, the same in every row of a one-plane profile', () => {
  const texels = profileTexels(parseIes(bytes(SMALL)))
  assert.equal(texels.length, PROFILE_SIDE * PROFILE_SIDE)
  for (const row of [0, 17, 255]) {
    assert.equal(texel(texels, row, 0), 1)
    assert.equal(texel(texels, row, 64), 0.75)
    assert.equal(texel(texels, row, 128), 0.5)
    assert.ok(Math.abs(texel(texels, row, 255) - 0.00390625) < 1e-5)
  }
})

test('the edition line, the line ends, the END line and the edition’s case change nothing of the grid', () => {
  const plain = parseIes(bytes(SMALL))
  for (const text of [
    SMALL.replace('IESNA:LM-63-2002\n', ''),
    SMALL.replaceAll('\n', '\r\n'),
    SMALL.replace('END\n', ''),
    SMALL.replace('END\n', 'END\r\n\r\n  '),
    SMALL.replace('IESNA:LM-63-2002', 'iesna:lm-63-1995'),
    SMALL.replace('IESNA:LM-63-2002', 'IESNA91'),
    `${SMALL}\0trailing bytes past the end`,
  ]) {
    const read = parseIes(bytes(text))
    assert.deepEqual([...read.candela], [...plain.candela], JSON.stringify(text))
    assert.deepEqual([...read.vAngles], [...plain.vAngles])
  }
})

test('a file the reader does not understand is refused, whole, saying why', () => {
  for (const [text, why] of [
    [SMALL.replace('TILT=NONE', 'TILT=INCLUDE\nTILT=NONE'), /only a file with TILT=NONE/],
    [SMALL.replace('TILT=NONE\n', ''), /lamp count is not positive/],
    [SMALL.replace('1 1000 2', '0 1000 2'), /lamp count is not positive/],
    [SMALL.replace('1 1000 2', '1 1000 -2'), /multiplier is negative/],
    [SMALL.replace('3 1 1 2', '-3 1 1 2'), /angle count is negative/],
    [SMALL.replace('3 1 1 2', '0 1 1 2'), /empty or larger than the file/],
    [SMALL.replace('3 1 1 2', '2000000000 2000000000 1 2'), /empty or larger than the file/],
    // Thirteen numbers need 25 bytes, two a number less the last's separator: 24 are left.
    [SMALL.replace('3 1 1 2', '6 1 1 2'), /empty or larger than the file/],
    [SMALL.replace('100 50 0\nEND\n', '100 50\n'), /ends inside the angle grid/],
    [SMALL.replace('0 90 180', '0 180 90'), /vertical angles are not ascending/],
    [
      'TILT=NONE\n1 1000 1 2 2 1 2 0 0 0 1 1 100\n0 90\n90 0\n10 20 30 40\n',
      /horizontal angles are not ascending/,
    ],
    [SMALL.replace('END\n', 'END\nmore\n'), /text after the candela/],
    ['', /lamp count is not positive/],
  ] as const)
    assert.throws(
      () => readLightProfile(bytes(text)),
      { code: 'INVALID_SCENE_LIGHT', message: why },
      text,
    )
})

test('a number is the decimal prefix of its token', () => {
  const read = parseIes(bytes(SMALL.replace('0 90 180', '+0.0e0 9e1abc 180.')))
  assert.deepEqual([...read.vAngles], [0, 90, 180])
  const prefixed = parseIes(bytes(SMALL.replace('100 50 0', 'x 1.5E+1 .5')))
  assert.deepEqual([...prefixed.candela], [0, 30, 1], 'a token with no number is 0')
  const counted = parseIes(bytes(SMALL.replace('1 1000 2 3', '99999999999 1000 2 3')))
  assert.equal(counted.candela.length, 3, 'a lamp count past 32 bits is read')
})

test('a file without light has the default brightness, and its texels, not numbers, read 0', () => {
  const dark = bytes(SMALL.replace('100 50 0', '0 0 0'))
  const [bits] = profileTexels(parseIes(dark))
  assert.ok((bits & 0x7c00) === 0x7c00 && (bits & 0x3ff) !== 0, 'the grid’s own texel is no number')
  const profile = readLightProfile(dark)
  assert.equal(profile.brightness, 1000)
  assert.ok(profile.texels.every((held) => held === 0))
})

/** Two horizontal angles, 0 and 90 (a quadrant), two vertical, 0 and 90, the greatest candela 40. */
const QUADRANT = 'TILT=NONE\n1 1000 1 2 2 1 2 0 0 0 1 1 100\n0 90\n0 90\n10 20 30 40\n'
/** The texels of `text`, and the share of the greatest a texel reads, from its row (a horizontal angle of `row` × 360 / 256°) and
 *  its column (a vertical angle of `column` × 180 / 256°). */
function shares(text: string) {
  const texels = profileTexels(parseIes(bytes(text)))
  return (row: number, column: number) => texel(texels, row, column)
}
const near = (read: number, wanted: number, what: string) =>
  assert.ok(Math.abs(read - wanted) < 1e-3, `${what}: ${read}, not ${wanted}`)

test('horizontal angles past the last fold back into the grid: mirrored in the odd quadrants, repeated in the even', () => {
  const at = shares(QUADRANT)
  // Row 57 is 80.15625°, row 71 its mirror about 90°; row 7 is 9.84375°, row 135 that angle in the third quadrant.
  near(at(57, 0), (10 + (20 * 80.15625) / 90) / 40, 'inside the quadrant')
  near(at(71, 0), at(57, 0), 'mirrored in the second')
  near(at(135, 0), at(7, 0), 'repeated in the third')
  assert.notEqual(at(57, 0), at(7, 0))
  const half = shares(QUADRANT.replace('0 90\n10', '30 90\n10'))
  near(half(7, 0), (10 + (20 * (90 - 30 - 9.84375 - 30)) / 60) / 40, 'before the first, mirrored')
})

test('a type A file reads its grid turned about the lamp’s axis, where a type C file reads it as it is', () => {
  const typeC = shares(QUADRANT)
  const typeA = shares(QUADRANT.replace('2 2 1 2', '2 2 3 2'))
  assert.equal(parseIes(bytes(QUADRANT.replace('2 2 1 2', '2 2 3 2'))).typeA, true)
  // Row 64 is 90°, column 64 is 45°: type A reads the axis's candela there, type C the grid's own.
  for (const [row, column, a, c] of [
    [0, 0, 10, 10],
    [64, 0, 10, 30],
    [64, 64, 10, 35],
  ]) {
    near(typeA(row, column), a / 40, `type A at row ${row}, column ${column}`)
    near(typeC(row, column), c / 40, `type C at row ${row}, column ${column}`)
  }
})

test('each profile read has an id of its own, never a compiled file’s, and is frozen', () => {
  const [a, b] = [readLightProfile(bytes(SMALL)), readLightProfile(bytes(SMALL).buffer)]
  assert.notEqual(a.id, b.id)
  assert.match(a.id, /^light-profile-read-\d+$/)
  assert.deepEqual(a.texels, b.texels, 'the bytes or their buffer read alike')
  assert.ok(Object.isFrozen(a) && a.isLightProfile)
})
