import { FLOAT32_MAX } from '../../../../../math/src/constants.ts'

/**
 * THE READER OF AN IES PHOTOMETRIC FILE (IESNA LM-63, the 1986, 1991, 1995 and 2002 editions alike), by the rules of the compiler's
 * own (`asset-compiler-rust/src/light_profile/ies.rs`), so that a profile a page reads is the one a scene's compile makes of the same
 * file.
 *
 * What it reads, in order: the lines up to `TILT=NONE` — the optional edition line and the keywords, stepped over alike (a file with
 * another tilt is refused) —; the numbers of the lamp and the grid; the vertical angles, the horizontal angles, then the candela of
 * every vertical angle of every horizontal angle, each multiplied by the file's candela multiplier; and an optional `END`. The text is read as the format's own
 * readers read it: a number is the longest decimal prefix of a token (a token that starts with none is 0), a line is at most 255
 * bytes, the bytes up to a space are a token. The numbers are single-precision floats, as the compiler's.
 */

/** What an IES file holds: its angles, the candela at each (a row for each horizontal angle, a column for each vertical one), how
 *  the angles are laid out, and its greatest candela, 0 at least. */
export interface Photometry {
  readonly vAngles: Float32Array
  readonly hAngles: Float32Array
  readonly candela: Float32Array
  /** Whether the file is of photometric type A, the one layout whose grid is read differently (`iesGrid.ts`). */
  readonly typeA: boolean
  readonly maxCandela: number
}

/** The longest line the reader keeps; a longer one is read as several. */
const LINE_BYTES = 255
const SPACE = 0x20,
  RETURN = 0x0d,
  NEWLINE = 0x0a

const isDigit = (byte: number | undefined) => byte !== undefined && byte >= 0x30 && byte <= 0x39
const isSign = (byte: number | undefined) => byte === 0x2b || byte === 0x2d

/** The bytes of a file up to its first NUL, read line by line and token by token. */
class Text {
  at = 0
  readonly bytes: Uint8Array
  constructor(file: Uint8Array) {
    const end = file.indexOf(0)
    this.bytes = end < 0 ? file : file.subarray(0, end)
  }
  get done() {
    return this.at >= this.bytes.length
  }
  /** Steps over the bytes that are no more than a space: spaces, tabs, line ends, controls. */
  skipSpace() {
    while (this.at < this.bytes.length && this.bytes[this.at] <= SPACE) this.at++
  }
  /** The next line, or, with `token`, the next run of bytes up to a space; the space or the line end that closes it is consumed and
   *  not returned. Leading spaces are stepped over first. */
  next(token: boolean): Uint8Array {
    this.skipSpace()
    const { bytes } = this,
      start = this.at
    for (let length = 0; length < LINE_BYTES && this.at < bytes.length; length++) {
      const byte = bytes[this.at]
      const pair = byte === RETURN && bytes[this.at + 1] === NEWLINE
      if (pair || byte === NEWLINE || (token && byte <= SPACE)) {
        this.at += pair ? 2 : 1
        return bytes.subarray(start, start + length)
      }
      this.at++
    }
    return bytes.subarray(start, this.at)
  }
  float() {
    return decimal(this.next(true))
  }
  integer() {
    return whole(this.next(true))
  }
}

/** The length of the longest prefix of `token` that is a decimal number: a sign, digits with an optional point, an exponent when
 *  digits follow it; 0 for none. */
function numberPrefix(token: Uint8Array) {
  const digits = (from: number) => {
    let end = from
    while (isDigit(token[end])) end++
    return end - from
  }
  let end = isSign(token[0]) ? 1 : 0
  const integral = digits(end)
  end += integral
  let fraction = 0
  if (token[end] === 0x2e) {
    fraction = digits(end + 1)
    end += 1 + fraction
  }
  if (integral + fraction === 0) return 0
  if (token[end] === 0x65 || token[end] === 0x45) {
    const sign = isSign(token[end + 1]) ? 1 : 0
    const exponent = digits(end + 1 + sign)
    if (exponent > 0) end += 1 + sign + exponent
  }
  return end
}

/** The bytes of `line` as text, a character a byte. */
function textOf(line: Uint8Array) {
  let text = ''
  for (const byte of line) text += String.fromCharCode(byte)
  return text
}

/** The decimal number a token starts with, as a single-precision float; 0 for none. */
const decimal = (token: Uint8Array) =>
  Math.fround(Number(textOf(token.subarray(0, numberPrefix(token)))))

/** The whole number a token starts with; 0 for none. The compiler holds it to 32 bits, which no count, no type and no unit this
 *  reader compares it with tells apart. */
function whole(token: Uint8Array) {
  let at = isSign(token[0]) ? 1 : 0,
    sum = 0
  for (; isDigit(token[at]); at++) sum = sum * 10 + token[at] - 0x30
  return token[0] === 0x2d ? -sum : sum
}

/** Steps over the lines to `TILT=NONE`: the edition's and the keywords. A file that names another tilt is refused; one with no
 *  tilt line at all reaches the lamp count at its end and is refused there. */
function header(text: Text) {
  while (!text.done) {
    const line = textOf(text.next(false))
    if (line === 'TILT=NONE') return
    if (line.startsWith('TILT=')) throw new Error('only a file with TILT=NONE is read')
  }
}

/** The next number of the angle grid. @throws Error where the file ends before it: a truncated file is refused, never read with
 *  zeros. */
function gridNumber(text: Text) {
  text.skipSpace()
  if (text.done) throw new Error('the file ends inside the angle grid')
  return text.float()
}

/** `count` numbers of the grid, none below the one before. */
function ascending(text: Text, count: number, why: string) {
  const out = new Float32Array(count)
  let least = -FLOAT32_MAX
  for (let k = 0; k < count; k++) {
    const value = gridNumber(text)
    if (value < least) throw new Error(why)
    out[k] = least = value
  }
  return out
}

/** The photometry of `file`. @throws Error saying why the file is not read. */
export function parseIes(file: Uint8Array): Photometry {
  const text = new Text(file)
  header(text)
  if (text.integer() < 1) throw new Error('the lamp count is not positive')
  text.float()
  const multiplier = text.float()
  if (multiplier < 0) throw new Error('the candela multiplier is negative')
  const vertical = text.integer(),
    horizontal = text.integer()
  if (vertical < 0 || horizontal < 0) throw new Error('an angle count is negative')
  // 1 is type C, 2 type B and 3 type A; any other number leaves the file read as type C.
  const typeA = text.integer() === 3
  // The units, the luminous opening, the ballast, the future-use word and the input watts: read to be stepped over.
  text.integer()
  for (let k = 0; k < 6; k++) text.float()
  // A grid needs at least a byte a number and one to part it from the next: a count beyond what the bytes left can hold is
  // refused before anything is allocated for it.
  const numbers = vertical + horizontal + vertical * horizontal
  if (!vertical || !horizontal || 2 * numbers - 1 > text.bytes.length - text.at)
    throw new Error('the angle grid is empty or larger than the file')
  const vAngles = ascending(text, vertical, 'the vertical angles are not ascending')
  const hAngles = ascending(text, horizontal, 'the horizontal angles are not ascending')
  const candela = new Float32Array(vertical * horizontal)
  let maxCandela = 0
  for (let k = 0; k < candela.length; k++) {
    candela[k] = gridNumber(text) * multiplier
    maxCandela = maxCandela >= candela[k] ? maxCandela : candela[k]
  }
  text.skipSpace()
  if (!text.done && textOf(text.next(true)) === 'END') text.skipSpace()
  if (!text.done) throw new Error('there is text after the candela values')
  return { vAngles, hAngles, candela, typeA, maxCandela }
}
