import { localFileGlobs, PHYSICS_LIBRARY, TEST_TS_GLOBS } from './scripts/git/repository-files.ts'
import { MATHS_FORMS, MATHS_HOME, MATHS_ORACLES } from './scripts/lint/lint-maths.ts'
import { UNBOUNDED_SPREADS } from './scripts/lint/lint-spread.ts'
import { CAPPED_BUFFERS, MEMORY_DOORS, MEMORY_MADE } from './scripts/lint/lint-buffers.ts'
import { INDEX_READERS, RAW_INDEX } from './scripts/lint/lint-corners.ts'
import { IMAGE_BEFORE, IMAGE_BEFORE_NAMED, VIEW_SOURCES } from './scripts/lint/lint-image-before.ts'
import { RAW_SUN, SUN_HOME } from './scripts/lint/lint-lights.ts'
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'

/** The `no-restricted-syntax` entries refused in every file: a list spread into a call of any
 *  number of arguments (`scripts/lint/lint-spread.ts`), a buffer capped by `maxByteLength`
 *  (`scripts/lint/lint-buffers.ts`) and a comparison with the image before written by hand on a
 *  runtime's count (`scripts/lint/lint-image-before.ts`). A later block that sets the rule for its
 *  own files replaces them there, so it spreads them too. */
const EVERY_FILE = [...UNBOUNDED_SPREADS, ...CAPPED_BUFFERS, ...IMAGE_BEFORE]

/** The same in the engine's browser sources (`VIEW_SOURCES`), the image before refused there on
 *  every frame or image number (`IMAGE_BEFORE_NAMED`, which holds `IMAGE_BEFORE`). */
const EVERY_VIEW_FILE = [...UNBOUNDED_SPREADS, ...CAPPED_BUFFERS, ...IMAGE_BEFORE_NAMED]

/** A block setting `no-restricted-syntax` to `entries` and those refused in every file for
 *  `files` but `ignores`, then the same for the engine's browser sources among them
 *  (`EVERY_VIEW_FILE`). Each block's `files` holds `VIEW_SOURCES`. */
const restrictedSyntax = (files: string[], ignores: string[], entries: object[]) => [
  { files, ignores, rules: { 'no-restricted-syntax': refused([...entries, ...EVERY_FILE]) } },
  {
    files: [VIEW_SOURCES],
    ignores,
    rules: { 'no-restricted-syntax': refused([...entries, ...EVERY_VIEW_FILE]) },
  },
]

/** The rule's entry refusing `entries`. */
function refused(entries: object[]): ['error', ...object[]] {
  return ['error', ...entries]
}

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      ...localFileGlobs(),
      `${PHYSICS_LIBRARY}/**`,
      '**/target/**',
      // Measurement bench outputs: extracted source trees are built there.
      '.mesure/**',
      // Worktrees and agents' logs inside the project (#452).
      '.worktrees/**',
    ],
  },
  js.configs.recommended,
  ...restrictedSyntax(['**/*.{ts,mts}'], [], []),
  // The inline forms of a formula `packages/math` holds (`scripts/lint/lint-maths.ts`), refused outside
  // it and its declared oracles. A later block that sets `no-restricted-syntax` for its own files
  // replaces these entries there, so it lists them too.
  ...restrictedSyntax(['**/*.{ts,mts}'], [MATHS_HOME, ...MATHS_ORACLES], MATHS_FORMS),
  // A geometry's index read raw outside the gate (`scripts/lint/lint-corners.ts`), refused in the
  // engine's runtime sources — the maths, which hold no geometry, and the tests apart — but in the
  // files that read it as the host built it. It replaces the entries above there, so it lists them.
  ...restrictedSyntax(
    ['packages/*/src/**/*.{ts,mts}'],
    [MATHS_HOME, ...MATHS_ORACLES, ...INDEX_READERS],
    [...RAW_INDEX, ...MATHS_FORMS],
  ),
  {
    // A WebAssembly memory made outside its doors (`scripts/lint/lint-buffers.ts`), in the engine's
    // runtime sources; a test module — a test, a fixture, a measure, a GPU proof — makes its own.
    files: ['packages/*/src/**/*.{ts,mts}'],
    ignores: [...MEMORY_DOORS, ...TEST_TS_GLOBS],
    rules: { 'no-restricted-properties': ['error', ...MEMORY_MADE] },
  },
  {
    // The store's raw sun read outside `shiningSunSlot`'s home (`scripts/lint/lint-lights.ts`), in the
    // browser engine's runtime sources; a test module reads it. It replaces the entries above there,
    // so it lists them, the memory's doors apart.
    files: ['packages/sdk-browser/src/**/*.{ts,mts}'],
    ignores: [SUN_HOME, ...MEMORY_DOORS, ...TEST_TS_GLOBS],
    rules: { 'no-restricted-properties': ['error', ...RAW_SUN, ...MEMORY_MADE] },
  },
  {
    files: MEMORY_DOORS,
    rules: { 'no-restricted-properties': ['error', ...RAW_SUN] },
  },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,mts}'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
        GPUBufferUsage: 'readonly',
        GPUTextureUsage: 'readonly',
        GPUShaderStage: 'readonly',
        GPUMapMode: 'readonly',
      },
    },
  },
  {
    files: ['**/*.{ts,mts}'],
    rules: {
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // The shadow scheduler reads these objects page by page: V8 keeps an object literal with an
    // accessor in dictionary mode, a hash lookup per read (#26). The plan and the request reader
    // are read a few times a frame.
    files: ['packages/sdk-core/src/scene/light/shadow/*.ts'],
    ignores: ['**/plan.ts', '**/requests.ts', ...MATHS_ORACLES],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ObjectExpression > Property[kind=/^(get|set)$/]',
          message:
            'A data field or a function, never an accessor: it puts the object in dictionary mode.',
        },
        ...RAW_INDEX,
        ...MATHS_FORMS,
        ...EVERY_FILE,
      ],
    },
  },
  {
    // Tests and golden fixtures; `timingDevice.ts` was a fixture before it joined the kit.
    files: ['**/*.test.ts', 'tests/fixtures/**/*.ts', 'tests/kit/gpu/timingDevice.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
)
