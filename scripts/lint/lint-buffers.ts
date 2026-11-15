// A buffer capped by `maxByteLength` — a resizable `ArrayBuffer`, a growable `SharedArrayBuffer` —
// reserves its whole cap of the process's address space when it is made, whatever bytes it holds,
// and a renderer refuses buffers once its reservations pass about a terabyte ("Array buffer
// allocation failed"): measured, 499 tables capped at 2 GiB taken, the 500th refused (#1599). Each
// is one AST selector of `no-restricted-syntax` (`eslint.config.ts`), refused in every file, its
// message naming the buffer of the bytes it holds and the one growth rule to grow it by
// (`packages/math/src/sequence/resized.ts`). `scripts/lint/lint-buffers.test.ts` plants each form
// and lints it through the config.

const message =
  'A buffer capped by `maxByteLength` reserves its whole cap of address space, which a renderer ' +
  'runs out of: a buffer of the bytes it holds, grown by `resized` ' +
  '(`packages/math/src/sequence/resized.ts`), its readers reading it through its owner.'

/** The `no-restricted-syntax` entries of the capped buffers: the option, named or quoted. */
export const CAPPED_BUFFERS = [
  { selector: "Property[key.name='maxByteLength']", message },
  { selector: "Property[key.value='maxByteLength']", message },
]
