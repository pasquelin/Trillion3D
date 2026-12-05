// The formats the compiler writes and the runtime reads, printed for the runtime
// (`../generate-shared-rules.ts`): the Rust compiler owns the version, the magic and the layout
// numbers of the manifest's binary, the voxel
// section, the world roots' products and the animation banks, and
// `packages/sdk-core/src/contracts/writtenFormats.ts` carries them to the readers, which re-export
// the ones their module is the home of.
import { join, posix } from 'node:path'
import { REPOSITORY_ROOT } from '../../git/repository-files.ts'
import { comment, header } from './statements.ts'
import { type RustConstant, rustConstants } from './rust.ts'
import { git } from '../../git/git-paths.ts'

const COMPILER = 'packages/asset-compiler-rust/src'
/** A written file's path from the repository root: the compiler's own, or a sibling crate's (`../../`). */
const located = (file: string) => posix.normalize(`${COMPILER}/${file}`)

/** Each Rust file and the constants it owns: the Rust name, then the name the readers know it by
 *  when they differ. */
const WRITTEN: readonly (readonly [string, readonly (string | readonly [string, string])[]])[] = [
  [
    'manifest_binary/version.rs',
    ['MANIFEST_BINARY_VERSION', 'MANIFEST_BINARY_MAGIC', 'MANIFEST_BINARY_HEADER_WORDS'],
  ],
  [
    '../../page-codec-wasm/src/culling.rs',
    ['CULLING_FANOUT', 'CULLING_STRIDE', 'CULLING_RECORD_FLOATS'],
  ],
  ['voxel.rs', ['VOXEL_VERSION']],
  [
    'voxel/bricks.rs',
    [
      ['BRICK_BYTES', 'VOXEL_BRICK_BYTES'],
      ['VOXEL_BYTES', 'VOXEL_RECORD_BYTES'],
    ],
  ],
  [
    '../../page-codec-wasm/src/voxel.rs',
    [
      'VOXEL_PAGE_MAGIC',
      'VOXEL_PAGE_HEAD_WORDS',
      'VOXEL_BRICK_WORDS',
      'VOXEL_PAGE_BRICKS',
      'VOXEL_BRICK_CORNERS',
      'VOXEL_BRICK_TRIANGLES',
      'GEOMETRY_VOXEL',
    ],
  ],
  [
    'baked_light_volume/format.rs',
    [
      'BAKED_LIGHT_VOLUME_VERSION',
      'BAKED_LIGHT_VOLUME_MAGIC',
      'BAKED_LIGHT_VOLUME_LAYERS',
      'BAKED_LIGHT_VOLUME_FIXED_WORDS',
      'BAKED_LIGHT_VOLUME_LAYER_WORDS',
      'BAKED_LIGHT_VOLUME_HEADER_WORDS',
      'BAKED_LIGHT_VOLUME_MAX_LAYOUT',
      'BAKED_LIGHT_VOLUME_FIRST_VERSION',
      'BAKED_LIGHT_VOLUME_CELL_HEADER_WORDS',
      'BAKED_LIGHT_VOLUME_CELL_RECORD_WORDS',
      'BAKED_LIGHT_VOLUME_CELL_TEXELS',
    ],
  ],
  ['hlod/chain.rs', ['WORLD_ROOTS_VERSION']],
  ['hlod/chain/builds/instanced.rs', [['ROW_BYTES', 'WORLD_ROOTS_ROW_BYTES']]],
  ['lib.rs', [['STREAM_BUNDLE_BYTES', 'STREAMING_PAGE_BYTES']]],
  ['texture.rs', ['TEXTURE_PREVIEW_VERSION', 'PREVIEW_BASE']],
  ['texture/levels.rs', ['TILE_SIZE', 'TILE_BORDER']],
  ['physics_cook.rs', ['PHYSICS_FORMAT_VERSION', 'PIECES_FORMAT_VERSION']],
  [
    'compiler/tables/motion/bank.rs',
    [
      'ANIMATION_BANKS_VERSION',
      'ANIMATION_BANKS_MAGIC',
      'ANIMATION_BANKS_HEADER_WORDS',
      'ANIMATION_BANK_BAKE_WORDS',
      'ANIMATION_BANK_ITEM_WORDS',
      'ANIMATION_BANK_KEY_FLOATS',
      'ANIMATION_BANK_INVERSE_FLOATS',
      'ANIMATION_BANK_LOOPING',
    ],
  ],
]

/** The constants whose magic is read as hexadecimal digits, as the files' bytes spell it. */
const HEX = /_MAGIC$/

const docOf = (doc: readonly string[]) => (doc.length ? `/**\n${comment(doc, ' * ')}\n */\n` : '')

/** The constants only the tests read, marked `@internal` so the production pass of `check:unused`
 *  passes them: the record of the culling builder's entry, which only fixture primitives use. */
const TEST_ONLY = new Set(['CULLING_RECORD_FLOATS'])

const joltDoc = [
  "The Jolt commit the engine's physics module is built from: the pin of the submodule",
  '`JoltPhysics` inside the physics module (`packages/physics-jolt-wasm`, itself a submodule),',
  "read from the module's index as the compiler's cook reads the submodule head (`build.rs`).",
]

/** The commit the physics module's index pins its Jolt submodule to. */
function joltCommit() {
  const physics = join(REPOSITORY_ROOT, 'packages', 'physics-jolt-wasm')
  const entry = git(physics, 'ls-files', '-s', 'JoltPhysics')
  const commit = entry.split(/\s+/)[1]
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) throw new Error('the Jolt submodule has no pin')
  return commit
}

/** The written formats' constants, printed for the runtime's readers. */
export function writtenFormatsTs() {
  const files = WRITTEN.map(([file]) => located(file))
  const declarations = WRITTEN.flatMap(([file, names]) => {
    const path = located(file)
    const constants = rustConstants(path)
    return names.map((entry) => {
      const [rust, name] = typeof entry === 'string' ? [entry, entry] : entry
      const found: RustConstant | undefined = constants.find((constant) => constant.name === rust)
      if (!found) throw new Error(`${path}: no constant '${rust}'`)
      const value = HEX.test(name) ? `0x${found.value.toString(16)}` : found.value
      const doc = TEST_ONLY.has(name)
        ? [`@internal ${found.doc[0]}`, ...found.doc.slice(1)]
        : found.doc
      return `${docOf(doc)}export const ${name} = ${value}`
    })
  })
  declarations.push(`${docOf(joltDoc)}export const JOLT_COMMIT = '${joltCommit()}'`)
  return `${header(files, '//')}
${declarations.join('\n\n')}
`
}
