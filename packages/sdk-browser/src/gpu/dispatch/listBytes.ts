// A list's bytes (`list.ts`), apart from its shader text: the byte rules read them without the
// renderer's (`../../modules/effects/motionBlur/motionBlurLayout.ts`), as the memory budget the CDN
// core splits at a world's creation does.

/** Words of a list's head: the indirect dispatch's three and the count. */
const LIST_HEAD = 4

/** Bytes of a list of `entries` entries of `words` words each. */
export const listBytes = (entries: number, words: number) => (LIST_HEAD + entries * words) * 4
