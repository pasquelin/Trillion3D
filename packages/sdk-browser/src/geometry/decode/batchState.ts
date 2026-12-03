import { loadedSdkWasm, requireSdkWasm, type SdkWasm } from '../../wasm/sdkWasm.ts'
import { WASM_ARENA_CONTRACT } from '../../wasm/wasmArena.ts'
import { CUT_VERSION } from '../../wasm/cutAbi.ts'
import { REQUEST_WORDS } from '../../wasm/encodeAbi.ts'
import { GEOMETRY_PAGE_FORMAT_VERSION } from '../../../../sdk-core/src/page/format.ts'

/**
 * The module the math batches run in: the SDK one, already loaded for page reading
 * (`../../frame/backend/readPage.ts`), so no second instantiation and no second linear memory.
 * The batches have one path, its kernels: a module that is missing, or whose compute contract is
 * not the one this loader expects, is refused by name, as the page reader refuses it.
 */

/** @internal The words a module answers of the layouts it was built for, beside what this code was written
 *  for: its compute contract, its run-time cut's answer (`CUT_VERSION`), the request block it reads
 *  (`REQUEST_WORDS`) and the geometry page format it checks — a word it does not export answers 0. */
export function moduleContract(wasm: Partial<SdkWasm>) {
  const word = (read: (() => number) | undefined) => (typeof read === 'function' ? read() : 0)
  return [
    ['computation contract', word(wasm.math_contract), WASM_ARENA_CONTRACT],
    ['cut answer version', word(wasm.cut_version), CUT_VERSION],
    ['request words', word(wasm.request_words), REQUEST_WORDS],
    ['page format version', word(wasm.page_version), GEOMETRY_PAGE_FORMAT_VERSION],
  ] as const
}

/** `wasm`, refused by name at each ask of the module — when the engine is made
 *  (`loadEngineCode`), a scene loads, a lot is made; never on an image's path — unless every
 *  layout it was built for is the one this code reads and writes (`moduleContract`): a module
 *  built from other sources would misread or refuse every mesh cut at run time, mesh by mesh. */
function contracted(wasm: SdkWasm) {
  const differ = moduleContract(wasm).filter(([, found, expected]) => found !== expected)
  if (differ.length) {
    const words = differ.map(
      ([name, found, expected]) => `${name} ${found}; this loader expects ${expected}`,
    )
    throw new Error(
      `SDK_WASM_CONTRACT: ${words.join(', ')} — kernels.wasm is not the build of this engine's sources: build it again (pnpm run build:wasm)`,
    )
  }
  return wasm
}

/** The module, checked against the batches' contract at each ask. Its loader alone keeps it
 *  (`requireSdkWasm`), and lets go of a failure a later ask may pass — a memory the browser
 *  refused, a read the network failed —: nothing is kept here, so a world opened after such a
 *  failure asks the module again. */
export const mathBatchModule = (): Promise<SdkWasm> => requireSdkWasm().then(contracted)

/** The module once it has arrived (`mathBatchModule`), for a lot made where nothing can wait — a
 *  lot that no longer holds its elements, remade: an error naming that it was not awaited. */
export const loadedMathBatchModule = () => contracted(loadedSdkWasm())
