/**
 * THE DIGEST OF A KEPT CUT (`cutStore.ts`), written with it and checked when it is read back: one
 * reading of the whole entry as 32-bit words — each value its tag then its content: a number its
 * double, a list of numbers its length then their doubles, any other list its length then its
 * items, a text its length then its hash (`fnv1a`), an object each field by its name's hash then
 * its value, then its count, a typed array its kind, its length then its bytes four a word, read
 * where they lie with no copy —, folded on four lanes by MurmurHash3's step (`foldWords`) and
 * finished by `mixWord`. Two different entries share it only by its odds (one in 2³² or so): a
 * damaged byte, a field lost or moved is another digest.
 *
 * Cost: about a millisecond for a cut of 1.5 MB (Node 26), where a CRC-32 of its bytes alone
 * (`crc32.ts`) takes 1.1: the four lanes fold a word in a third of a nanosecond, and a cut's bytes
 * are nearly all its words.
 */
import { mixWord } from '../../../../math/src/scalar/integers.ts'
import { fnv1a } from '../../../../math/src/scalar/textHash.ts'

/** The tags of the digest's words: each value is read as its tag, then its content. */
const NUMBER = 1,
  STRING = 2,
  ARRAY = 3,
  OBJECT = 4,
  BYTES = 5,
  NULL = 6,
  UNDEFINED = 7,
  TRUE = 8,
  FALSE = 9,
  NUMBERS = 10

/** One word folded into a lane: MurmurHash3's step. */
const step = (h: number, w: number) => {
  const k = Math.imul(w, 0xcc9e2d51)
  h ^= Math.imul((k << 15) | (k >>> 17), 0x1b873593)
  return (Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64) | 0
}

/** The four lanes and the words folded: word `n` goes to lane `n % 4`, so that four chains run
 *  side by side. Where the lanes start: four words apart. */
const lanes = new Int32Array(4)
const SEEDS = [0, 0x9e3779b9, 0x7f4a7c15, 0x632be59b]
let folded = 0

/** `words[0..count)` folded into the lanes, each to the lane of its rank among all words folded:
 *  the digest is one of the words alone, wherever a run of them is cut. */
function foldWords(words: Uint32Array, count: number) {
  let i = 0
  for (; i < count && (folded + i) & 3; i++) {
    const lane = (folded + i) & 3
    lanes[lane] = step(lanes[lane], words[i])
  }
  let a = lanes[0],
    b = lanes[1],
    c = lanes[2],
    d = lanes[3]
  for (; i + 3 < count; i += 4) {
    a = step(a, words[i])
    b = step(b, words[i + 1])
    c = step(c, words[i + 2])
    d = step(d, words[i + 3])
  }
  ;((lanes[0] = a), (lanes[1] = b), (lanes[2] = c), (lanes[3] = d))
  for (; i < count; i++) {
    const lane = (folded + i) & 3
    lanes[lane] = step(lanes[lane], words[i])
  }
  folded += count
}

/** The words written before they are folded: tags, numbers, lengths and hashes. */
const STREAM = 1 << 14
const stream = new Uint32Array(STREAM)
let at = 0
/** Doubles read as their words: one number, or a list of them copied whole. */
const doubles = new Float64Array(STREAM / 2),
  doubleWords = new Uint32Array(doubles.buffer)
/** The word each field name is read as (`fnv1a`), made once a name: a cut's few names. */
const fieldWords = new Map<string, number>()

function flush() {
  foldWords(stream, at)
  at = 0
}

function put(w: number) {
  if (at === STREAM) flush()
  stream[at++] = w
}

/** A number as its double; every not-a-number is one, whatever its bits. */
function number(x: number) {
  doubles[0] = x === x ? x : NaN
  put(doubleWords[0])
  put(doubleWords[1])
}

function text(s: string) {
  put(s.length)
  put(fnv1a(s))
}

/** Whether a list's item is a number. */
const isNumber = (item: unknown) => typeof item === 'number'

/** A list of numbers: its length then their doubles, a long one copied whole to be folded. */
function numbers(list: readonly number[]) {
  put(NUMBERS)
  put(list.length)
  if (list.length <= 16) {
    for (let i = 0; i < list.length; i++) number(list[i])
    return
  }
  flush()
  for (let from = 0; from < list.length; from += doubles.length) {
    const part = list.length <= doubles.length ? list : list.slice(from, from + doubles.length)
    doubles.set(part)
    for (let i = 0; i < part.length; i++) if (part[i] !== part[i]) doubles[i] = NaN
    foldWords(doubleWords, part.length * 2)
  }
}

/** A typed array: its kind and length, then its bytes, four a word; a view off the words'
 *  alignment is copied first — a cut's never is. */
function bytes(v: ArrayBufferView) {
  put(BYTES)
  text(v.constructor.name)
  put(v.byteLength)
  const whole = v.byteLength >>> 2,
    tail = v.byteLength & 3
  flush()
  foldWords(
    v.byteOffset % 4 === 0
      ? new Uint32Array(v.buffer, v.byteOffset, whole)
      : new Uint32Array(new Uint8Array(v.buffer, v.byteOffset, whole * 4).slice().buffer),
    whole,
  )
  if (!tail) return
  const end = new Uint8Array(v.buffer, v.byteOffset + whole * 4, tail)
  put(end[0] | (end[1] << 8) | (end[2] << 16))
}

/** An object: each field by its name's word then its value, then its count. */
function fields(v: object) {
  put(OBJECT)
  let count = 0
  for (const name in v) {
    let w = fieldWords.get(name)
    if (w === undefined) fieldWords.set(name, (w = fnv1a(name)))
    put(w)
    walk((v as Record<string, unknown>)[name])
    count++
  }
  put(count)
}

function walk(v: unknown): void {
  if (typeof v === 'number') {
    put(NUMBER)
    number(v)
  } else if (typeof v === 'string') {
    put(STRING)
    text(v)
  } else if (typeof v === 'boolean') put(v ? TRUE : FALSE)
  else if (v === null) put(NULL)
  else if (typeof v !== 'object') put(UNDEFINED)
  else if (ArrayBuffer.isView(v)) bytes(v)
  else if (!Array.isArray(v)) fields(v)
  else if (v.every(isNumber)) numbers(v)
  else {
    put(ARRAY)
    put(v.length)
    for (let i = 0; i < v.length; i++) walk(v[i])
  }
}

/** The digest of `value`, a kept cut: see the module's head. */
export function entryDigest(value: unknown): number {
  lanes.set(SEEDS)
  folded = at = 0
  walk(value)
  flush()
  let h = folded
  for (const lane of lanes) h = step(h, lane)
  return mixWord(h)
}
