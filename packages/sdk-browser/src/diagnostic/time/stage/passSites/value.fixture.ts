// What the pass-site scan knows an expression is worth (`../passSites.fixture.ts`): every
// alternative of it, each a text around the parameters it waits on, a literal, a property held at
// run time, the elements a callback makes, nothing, or what cannot be known; how the texts of two
// expressions are joined, and a parameter given its values; and how a value is read once.
import type ts from 'typescript'

/** A property of an object (its name), an element of an array (its index), or every one (`*`). */
export type Key = string | number

/** A parameter a value stands for, and the properties then read from it; with `keys`, the names of
 *  the properties of the object read so (an `Object.entries` walk's keys). */
export interface Hole {
  readonly param: ts.ParameterDeclaration
  readonly path: readonly Key[]
  readonly keys?: boolean
}

/** A piece of a text: written out, or a parameter it waits on (`Hole`). */
type Piece = string | Hole

/** A text: its pieces in order, a written one never beside another. */
export type Text = { readonly kind: 'text'; readonly pieces: readonly Piece[] }

/** One alternative of what an expression is worth: a text (around the parameters it waits on), an
 *  object or array literal, a property of an object only built at run time (`held`), an array made
 *  by a callback (`elements`: what it returns), nothing (`absent`: no such property), or what the
 *  scan cannot know (`unknown`). */
export type Value =
  | Text
  | {
      readonly kind: 'literal'
      readonly node: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression
    }
  | { readonly kind: 'held'; readonly path: readonly Key[] }
  | { readonly kind: 'elements'; readonly values: readonly Value[] }
  | { readonly kind: 'absent' }
  | { readonly kind: 'unknown'; readonly why: string }

/** A runtime span inside a label. */
const SPAN = '${}'
/** How many alternatives a template keeps. */
const MAX_ALTERNATIVES = 256

/** A text with no parameter in it. */
export const text = (written: string): Value => ({ kind: 'text', pieces: [written] })
/** A text that is the parameter `hole` alone. */
export const holeText = (hole: Hole): Value => ({ kind: 'text', pieces: [hole] })
/** What the scan cannot know, and why. */
export const unknown = (why: string): Value => ({ kind: 'unknown', why })
/** No such property. */
export const ABSENT: Value = { kind: 'absent' }

/** The parameters the text `v` waits on, in its order. */
export const holesOf = (v: Text) =>
  v.pieces.filter((piece): piece is Hole => typeof piece !== 'string')

/** Whether `v` is a text that waits on no parameter. */
export const isWritten = (v: Value) =>
  v.kind === 'text' && v.pieces.every((piece) => typeof piece === 'string')

/** The parameter the value `v` is alone, if it is one. */
export const loneHole = (v: Value): Hole | undefined =>
  v.kind === 'text' && v.pieces.length === 1 && typeof v.pieces[0] !== 'string'
    ? v.pieces[0]
    : undefined

/** The text `v` gives written out, a span for each parameter it waits on. */
export const written = (v: Text) =>
  v.pieces.map((piece) => (typeof piece === 'string' ? piece : SPAN)).join('')

/** The pieces of `v`: its own, a span for what is no text. */
const piecesOf = (v: Value): readonly Piece[] => (v.kind === 'text' ? v.pieces : [SPAN])

/** `a` then `b`, two written pieces that meet made one, an empty one dropped. */
function concat(a: readonly Piece[], b: readonly Piece[]): Text {
  const pieces: Piece[] = []
  for (const piece of [...a, ...b]) {
    const last = pieces.at(-1)
    if (piece === '') continue
    if (typeof piece === 'string' && typeof last === 'string')
      pieces[pieces.length - 1] = last + piece
    else pieces.push(piece)
  }
  return { kind: 'text', pieces: pieces.length ? pieces : [''] }
}

/** `after` joined after `before`, every alternative of each, the parameters of both kept. */
export function joined(before: readonly Value[], after: readonly Value[]): Value[] {
  const out: Value[] = []
  for (const a of before)
    for (const b of after) {
      if (out.length >= MAX_ALTERNATIVES) return out
      out.push(concat(piecesOf(a), piecesOf(b)))
    }
  return out
}

/** The text `v` with its parameter `hole` given each of `values`; a text that is `hole` alone is
 *  `values` themselves, whatever they are. */
export function filled(v: Text, hole: Hole, values: readonly Value[]): Value[] {
  const at = v.pieces.indexOf(hole)
  if (at < 0) return [v]
  if (v.pieces.length === 1) return [...values]
  const before: Text = { kind: 'text', pieces: v.pieces.slice(0, at) }
  const after: Text = { kind: 'text', pieces: v.pieces.slice(at + 1) }
  return joined(joined([before], values), [after])
}

/** What `cache` holds for `key`, read by `read` on first use — `pending` while it reads, so a value
 *  that reads itself ends. */
export function once<K>(
  cache: Map<K, Value[]>,
  key: K,
  pending: Value[],
  read: () => Value[],
): Value[] {
  let values = cache.get(key)
  if (!values) {
    cache.set(key, pending)
    cache.set(key, (values = read()))
  }
  return values
}
