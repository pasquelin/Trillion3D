// A buffer capped by `maxByteLength` — a resizable `ArrayBuffer`, a growable `SharedArrayBuffer` —
// reserves its whole cap of the process's address space when it is made, whatever bytes it holds,
// and a renderer refuses buffers once its reservations pass about a terabyte ("Array buffer
// allocation failed"): measured, 499 tables capped at 2 GiB taken, the 500th refused (#1599). The
// cap is the constructors' one option, so a constructor given any second argument is refused, the
// options however made — inline, apart, a member assigned, a computed key —, the constructor named
// or read from the global object. AST selectors of `no-restricted-syntax` (`eslint.config.ts`),
// refused in every file. A WebAssembly memory reserves its address space the same way: it is made
// at its doors alone (`MEMORY_DOORS`), any other reach of `WebAssembly.Memory` refused by
// `no-restricted-properties` in the engine's runtime sources, a test module's own apart. Not read:
// a constructor reached by `Reflect.construct` or by a computed member
// (`globalThis['ArrayBuffer']`), and a memory through the global object
// (`globalThis.WebAssembly.Memory`), which `no-restricted-properties` cannot name.
// `scripts/lint/lint-buffers.test.ts` plants each form and lints it through the config.

const message =
  'A buffer given options is capped by `maxByteLength`, their one member, and reserves its whole ' +
  'cap of address space, which a renderer runs out of: a buffer of the bytes it holds, grown by ' +
  '`resized` (`packages/math/src/sequence/resized.ts`), its readers reading it through its owner.'

/** A buffer's constructor read from the global object, by any of its names. */
const GLOBAL_BUFFER =
  '[callee.object.name=/^(globalThis|self|window)$/][callee.property.name=/^(Shared)?ArrayBuffer$/]'

/** The `no-restricted-syntax` entries of the capped buffers: a buffer's constructor given options,
 *  named (`ArrayBuffer`) or read from the global object (`globalThis.ArrayBuffer`). */
export const CAPPED_BUFFERS = [
  { selector: 'NewExpression[callee.name=/^(Shared)?ArrayBuffer$/][arguments.length>1]', message },
  { selector: `NewExpression${GLOBAL_BUFFER}[arguments.length>1]`, message },
]

/** The files that make a WebAssembly memory: the compilation's job memory (`jobMemoryOf`, through
 *  the engine's door to its stores, `madeAt`) and the physics module's (`joltModule.ts`). */
export const MEMORY_DOORS = [
  'packages/sdk-browser/src/compiler/compilerHost.ts',
  'packages/sdk-browser/src/physics/joltModule.ts',
]

/** The `no-restricted-properties` entry of a WebAssembly memory made outside its doors. */
export const MEMORY_MADE = [
  {
    object: 'WebAssembly',
    property: 'Memory',
    message:
      'A WebAssembly memory reserves address space, which a renderer runs out of: it is made at ' +
      'its doors alone (`MEMORY_DOORS`, `scripts/lint/lint-buffers.ts`).',
  },
]
