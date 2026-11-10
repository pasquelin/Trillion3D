import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { BrowserListOptions, BrowserSource } from '../../compiler/browserCompile.ts'
import { families } from '../../session/host/families.ts'

/** What the compiler's fit was asked, and what it answers: the page's compiler stood in for by
 *  one that answers `fitted`, `run` then given back its own. */
export async function withCompiler(
  fitted: (forced: readonly number[]) => RagdollAsset | null,
  run: (
    asked: { source: BrowserSource; job: BrowserListOptions; forced: number[] }[],
  ) => Promise<void>,
) {
  const asked: { source: BrowserSource; job: BrowserListOptions; forced: number[] }[] = []
  const held = families as unknown as Record<string, unknown>
  const own = held.browserCompiler
  const fitRagdollInPage = async (
    source: BrowserSource,
    job: BrowserListOptions,
    forced: readonly number[],
  ) => {
    asked.push({ source, job, forced: [...forced] })
    return { ragdoll: fitted(forced), files: new Map() }
  }
  held.browserCompiler = { load: async () => ({ fitRagdollInPage }) }
  try {
    await run(asked)
  } finally {
    held.browserCompiler = own
  }
}

/** A source the stand-in compiler is handed. */
export const source: BrowserSource = {
  files: new Map([['body.gltf', new Uint8Array(1)]]),
  main: 'body.gltf',
}
