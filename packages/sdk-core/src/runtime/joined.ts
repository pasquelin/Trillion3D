/** The members of every type of the union `U`, all at once. */
export type UnionToIntersection<U> = (U extends unknown ? (u: U) => void : never) extends (
  i: infer I,
) => void
  ? I
  : never

/** The members of every part of `P`, each with its type. */
type Joined<P extends readonly object[]> = P extends readonly [infer F, ...infer R extends object[]]
  ? F & Joined<R>
  : unknown

declare const JOINED: unique symbol

/** What `joined` returns: an object with no own property, every member on its prototype, so a
 *  spread, `Object.keys`/`values`/`entries`, `Object.assign` from it, `structuredClone`,
 *  `JSON.stringify` and `for…in` see nothing. A brand for the types alone, nothing at run time:
 *  `scripts/check/check-joined-spreads.ts` refuses each of those on a type that carries it, and a
 *  type a joined object is declared as carries it too. */
export type JoinedObject = { readonly [JOINED]?: never }

/** The prototypes `joined` made: a part that is one of its objects brings the members it holds there. */
const PROTOTYPES = new WeakSet<object>()

/** The members of `a` and of every later part, each accessor kept as an accessor — a spread would
 *  read it once and keep the value —, a later part's over an earlier's: the instance of a class
 *  made for them, every member on its prototype. Members added to an object one by one make it a
 *  dictionary, every read of it a lookup by name; a class's instance and its prototype stay fast. */
export function joined<A extends object>(a: A): A & JoinedObject
export function joined<A extends object, P extends object[]>(
  a: A,
  ...parts: P
): A & Joined<P> & JoinedObject
export function joined(a: object, ...parts: object[]) {
  class Joined {}
  PROTOTYPES.add(Joined.prototype)
  for (const part of [a, ...parts]) {
    const inherited = Object.getPrototypeOf(part)
    if (PROTOTYPES.has(inherited)) {
      const { constructor: _, ...members } = Object.getOwnPropertyDescriptors(inherited)
      Object.defineProperties(Joined.prototype, members)
    }
    Object.defineProperties(Joined.prototype, Object.getOwnPropertyDescriptors(part))
  }
  return new Joined()
}
