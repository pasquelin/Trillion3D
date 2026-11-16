/**
 * A literal name is checked by TypeScript (`KnownName`), as
 * `GET_MEMBER_NAME_CHECKED` checks one at compile time.
 */

/**
 * `N` itself where it is one of `Known`, or where it is a name no literal type holds — one read at
 * run time, checked there; `Known` where it is another literal, which TypeScript then refuses:
 * `set(material, 'rougness', …)` is an error before it runs.
 */
export type KnownName<N extends string, Known extends string> = string extends N
  ? N
  : N extends Known
    ? N
    : Known
