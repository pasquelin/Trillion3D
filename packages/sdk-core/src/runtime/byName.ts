/**
 * A FIELD BY NAME, as Unreal's reflection finds a property by its name (`FindFProperty`) and its
 * Details panel writes one through a property handle: a field named at run time — by a form, a
 * saved file, an agent — is read and written through the fields family (`fields()`,
 * `../../../sdk-browser/src/api/fieldsFamily.ts`), loaded once, as Unreal keeps a property's editor
 * metadata out of a shipping build: the core carries no table of names nor check, and no engine
 * object a member for them. A literal name is checked by TypeScript (`KnownName`), as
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
