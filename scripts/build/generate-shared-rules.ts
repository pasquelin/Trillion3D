// The rules the engine runs in more than one language, each written once in TypeScript and printed
// here into the others: the wave model (`packages/sdk-core/src/fluids/waves.ts`, `waveRest.ts`)
// into the GPU deformation's WGSL and the physics module's C++, `Math.hypot` of three numbers
// (`packages/math/src/float/hypot.ts`) into the physics module's C++, the compiler's cache formats and
// defaults and the family refusal's public code (`shared-rules/abi.ts`), the frame a normal map
// read through a UV transform bends in into the HLOD bake's WGSL (`shared-rules/bakeFrame.ts`,
// the engine's own WGSL printed whole), and so the context a material graph's bake reads
// (`shared-rules/bakeGraph.ts`). The physics word layouts
// (`packages/sdk-core/src/physics/layout.ts`) go into the physics module's C++ the same way. The
// page format's constants, the DAG's cluster size and the page encoder's ABI words are written once
// in Rust (`packages/page-codec-wasm`, `dag.rs`) and printed into the TypeScript readers
// (`shared-rules/pageFormat.ts`), from which the WGSL routines are built; so are the versions, magics and
// layout numbers of the manifest's binary, which the
// compiler writes (`shared-rules/formats.ts`). The material graph's node sentences, the
// documentation of the calls that add them, go into the LLM kit's table of the nodes
// (`shared-rules/materialNodes.ts`); the defaults of the objects' fields a form draws, read off a
// fresh object of each kind, and their schema, read from the declarations, into its table of the
// objects' defaults (`shared-rules/objectDefaults.ts`) — what each kind of material reads is
// printed apart, its probe minutes long (`generate-material-reads.ts`); a material's, a light's and
// a mesh's fields by name, read from their declarations, into the table their `set` and their
// makers refuse by, and the world options `Fields.settings` refuses by name into a table of their
// own (`shared-rules/fieldTables.ts`).
// The printer reads the source's own syntax tree and keeps
// every operation in its order, so each language computes what the source writes, operand for
// operand. `--check` (a gate of `pnpm run validate`) fails when a printed file is not what its
// source prints today.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import prettier from 'prettier'
import { compilerAbiRust, familyLoadFailedId } from './shared-rules/abi.ts'
import { bakeFrameWgsl } from './shared-rules/bakeFrame.ts'
import { bakeGraphsJson, bakeGraphWgsl } from './shared-rules/bakeGraph.ts'
import { displacementBakeAbiRust } from './shared-rules/displacementBake.ts'
import { distanceFieldAbiRust } from './shared-rules/distanceField.ts'
import { distanceFieldKernelTs } from './shared-rules/distanceFieldKernel.ts'
import { writtenFormatsTs } from './shared-rules/formats.ts'
import { hairStrandsAbiRust } from './shared-rules/hairStrands.ts'
import { hypotHeader } from './shared-rules/hypot.ts'
import { lightmapBakeAbiRust } from './shared-rules/lightmapBake.ts'
import { fieldTablesTs, worldOptionTablesTs } from './shared-rules/fieldTables.ts'
import { materialNodeDescriptionsTs } from './shared-rules/materialNodes.ts'
import { meshAbiRust } from './shared-rules/meshAbi.ts'
import { meshImprintsAbiRust } from './shared-rules/meshImprints.ts'
import { objectDefaultsTs } from './shared-rules/objectDefaults.ts'
import { physicsLayoutHeader } from './shared-rules/layout.ts'
import { physicsCookRulesRust } from './shared-rules/physicsCook.ts'
import { physicsLibrary, REPOSITORY_ROOT } from '../git/repository-files.ts'
import { pageEncoderAbiTs, pageFormatTs, runtimeCutAbiTs } from './shared-rules/pageFormat.ts'
import { ragdollAbiRust } from './shared-rules/ragdoll.ts'
import { ragdollTuningDocsTs } from './shared-rules/ragdollTuningDocs.ts'
import { rayTracingAbiRust } from './shared-rules/rayTracing.ts'
import { waveModelHeader, waveTermsWgsl } from './shared-rules/waves.ts'

/** `text` as the repository formats a file of `path`'s kind. */
async function formatted(path: string, text: string) {
  if (path.endsWith('.ts') || path.endsWith('.json')) {
    const config = await prettier.resolveConfig(join(REPOSITORY_ROOT, path))
    return prettier.format(text, { ...config, filepath: join(REPOSITORY_ROOT, path) })
  }
  if (path.endsWith('.rs')) {
    const done = spawnSync('rustfmt', ['--edition', '2021'], {
      input: text,
      encoding: 'utf8',
      cwd: join(REPOSITORY_ROOT, dirname(path)),
    })
    if (done.status !== 0) throw new Error(`rustfmt refused ${path}:\n${done.stderr}`)
    return done.stdout
  }
  return text
}

const outputs: Record<string, () => string> = {
  'packages/sdk-browser/src/modules/deformation/waveTermsWgsl.ts': waveTermsWgsl,
  'packages/physics-jolt-wasm/drivers/jolt/water/waveModel.h': waveModelHeader,
  'packages/physics-jolt-wasm/drivers/jolt/world/layout.h': physicsLayoutHeader,
  'packages/physics-jolt-wasm/drivers/jolt/world/hypot.h': hypotHeader,
  'packages/sdk-core/src/page/format.ts': pageFormatTs,
  'packages/sdk-core/src/contracts/writtenFormats.ts': writtenFormatsTs,
  'packages/sdk-browser/src/wasm/encodeAbi.ts': pageEncoderAbiTs,
  'packages/sdk-browser/src/wasm/cutAbi.ts': runtimeCutAbiTs,
  'packages/asset-compiler-rust/src/shared_math/abi.rs': compilerAbiRust,
  'packages/geometry-rust/src/abi_meshes.rs': meshAbiRust,
  'packages/asset-compiler-rust/src/distance_field/abi.rs': distanceFieldAbiRust,
  'packages/sdk-core/src/lighting/distanceFieldKernel.ts': distanceFieldKernelTs,
  'packages/asset-compiler-rust/src/physics_cook/rules.rs': physicsCookRulesRust,
  'packages/asset-compiler-rust/src/imprint_representation/abi.rs': meshImprintsAbiRust,
  'packages/asset-compiler-rust/src/ray_tracing/abi.rs': rayTracingAbiRust,
  'packages/asset-compiler-rust/src/hair_strands/abi.rs': hairStrandsAbiRust,
  'packages/asset-compiler-rust/src/displace/abi.rs': displacementBakeAbiRust,
  'packages/asset-compiler-rust/src/baked_light_volume/bake/abi.rs': lightmapBakeAbiRust,
  'packages/asset-compiler-rust/src/compiler/tables/ragdoll/abi.rs': ragdollAbiRust,
  'packages/asset-compiler-rust/src/hlod/flatten/bake/gpu/frame.wgsl': bakeFrameWgsl,
  'packages/asset-compiler-rust/src/hlod/flatten/bake/gpu/graph_context.wgsl': bakeGraphWgsl,
  'packages/asset-compiler-rust/src/tests/graphs.json': bakeGraphsJson,
  'packages/sdk-browser/src/session/host/familyLoadFailedId.ts': familyLoadFailedId,
  'packages/sdk-core/src/llm/materialNodeDescriptions.ts': materialNodeDescriptionsTs,
  'packages/sdk-core/src/llm/objectDefaultsSchema.ts': objectDefaultsTs,
  'packages/sdk-core/src/llm/ragdollTuningDocs.ts': ragdollTuningDocsTs,
  'packages/sdk-core/src/world/fields/fieldTables.ts': fieldTablesTs,
  'packages/sdk-core/src/world/fields/worldOptionTables.ts': worldOptionTablesTs,
}

// Three of the printed files are the physics library's: none is written in an empty folder.
physicsLibrary()
const stale: string[] = []
for (const [path, print] of Object.entries(outputs)) {
  const text = await formatted(path, print())
  if (!process.argv.includes('--check')) writeFileSync(join(REPOSITORY_ROOT, path), text)
  else if (readFileSync(join(REPOSITORY_ROOT, path), 'utf8') !== text) stale.push(path)
}
if (stale.length)
  throw new Error(
    `printed from an older source: ${stale.join(', ')}; run \`pnpm run generate:shared-rules\``,
  )
