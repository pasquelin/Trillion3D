// What each kind of material reads, printed into the LLM kit (`MATERIAL_READS`) off the engine's own
// resolves (`shared-rules/materialReads.ts`): a step of its own beside the rules
// `generate-shared-rules.ts` prints, since its probe drives every kind through the world's material
// table in every state — minutes, not seconds. `--check` fails when the printed table is not what
// the probe reads: a gate of `pnpm run validate`'s TypeScript group (`../check/validate-steps.ts`),
// and of `pnpm run check:changed` where a change reaches the probe (`../check/changed-steps.ts`).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import prettier from 'prettier'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { materialReads } from './shared-rules/materialReads.ts'
import { header } from './shared-rules/statements.ts'

/** The printed table, the LLM kit's. */
const MATERIAL_READS_FILE = 'packages/sdk-core/src/llm/materialReads.ts'

/** The module of the table, the LLM kit's `MATERIAL_READS`. */
const materialReadsTs = () => `${header(
  [
    'packages/sdk-browser/src/session/world/materials/materials.ts',
    'packages/sdk-browser/src/session/world/materials/surface.ts',
    'packages/sdk-browser/src/geometry/pages/surfaceRecord.ts',
    'packages/sdk-browser/src/materials/table/materialRecord.ts',
    'packages/sdk-browser/src/materials/table/lobeRecord.ts',
    'packages/sdk-core/src/world/geometry/drawn.ts',
    'packages/sdk-core/src/physics/matter.ts',
    'packages/sdk-core/src/world/material/postProcessMaterial.ts',
    'packages/sdk-browser/src/session/world/decals.ts',
    'packages/sdk-browser/src/lighting/lightFunction/graphSlot.ts',
    'packages/sdk-core/src/world/material/graph/outputs.ts',
    'packages/sdk-core/src/world/material/graph/fieldOutputs.ts',
    'packages/sdk-core/src/llm/materialBlend.ts',
    'packages/sdk-browser/src/session/world/materials/notDrawn.ts',
    'scripts/build/shared-rules/materialReadReaders.ts',
    'scripts/build/shared-rules/materialReadWords.ts',
    'scripts/build/shared-rules/materialReadProbe.ts',
    'scripts/build/shared-rules/materialReadStates.ts',
    'scripts/build/shared-rules/materialReadFields.ts',
    'scripts/build/shared-rules/materialReads.ts',
  ],
  '//',
  'material-reads',
)}
import type { MaterialReads } from './types.ts'

// A printed table, read off the engine's resolves, never written by hand.
// jscpd:ignore-start
/**
 * What each kind of material reads, as Unreal's material editor greys out the inputs its domain,
 * blend and shading model leave unused (\`IsPropertyActive\`, \`UMaterial::CanEditChange\`): each kind
 * (\`material.kind\`) with its row — the fields by name (\`fields()\`) and the maps that change what the
 * engine draws or simulates of what wears it in some state of the kind (\`MaterialKindReads\`) —, what
 * each shading model, each blend, both and a worn graph leave unread of that row, the fields that
 * stand for each output of a graph and the settings only a graph reads (\`graph\`), and what the API
 * takes that no kind draws, and why (\`notDrawn\`). A field a kind does not read is taken all the
 * same, by its member and by \`fields().set\`, kept and not drawn, as Unreal keeps the value of an
 * input it greys out — but a map its family never reads (a tone ramp, a matcap's colour map, an
 * unlit family's normal map), which a material refuses at the write (\`unreadMapRefusal\`). The
 * blend each \`blends\` key names is the one \`materialBlend\` gives the material.
 */
export const MATERIAL_READS: MaterialReads = ${JSON.stringify(materialReads())}
// jscpd:ignore-end
`

const path = join(REPOSITORY_ROOT, MATERIAL_READS_FILE)
const config = await prettier.resolveConfig(path)
const text = await prettier.format(materialReadsTs(), { ...config, filepath: path })
if (!process.argv.includes('--check')) writeFileSync(path, text)
else if (readFileSync(path, 'utf8') !== text)
  throw new Error(
    `${MATERIAL_READS_FILE} is printed from an older source; run \`pnpm run generate:material-reads\``,
  )
