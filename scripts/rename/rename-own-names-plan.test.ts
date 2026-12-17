// The rename of a repository: the plan over staged trees, a folder move's rewrites, a second run,
// the excluded Rust files, and the delta of public names. The text rename is in
// `rename-own-names.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { applyPlan, planRename } from './rename-own-names.ts'
import { type PublicName, type RenameMap } from './rename-map.ts'
import { OUTPUT_ONLY, SDK_EXPORTS, TABLE_KINDS } from './rename-delta-names.ts'
import { publicDelta, writeDelta } from './rename-report.ts'
import { RENAMED, RENAMED_VALUES } from '../../packages/sdk-core/src/contracts/renamedNames.ts'

/** A repository holding `files`, each staged. */
function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'own-names-'))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  execFileSync('git', ['init', '-q'], { cwd: root })
  execFileSync('git', ['add', '-A'], { cwd: root })
  return root
}

const SMALL: RenameMap = {
  contentRoots: ['src/', 'docs/'],
  contentTypes: ['.ts', '.md'],
  exclude: { paths: [], keys: [] },
  folders: [['src/bounce/screen', 'src/bounce/viewProbes']],
  files: [],
  keep: [],
  identifiers: [
    {
      term: 'screen probe',
      forms: [
        ['screenProbe', 'viewProbe'],
        ['ScreenProbe', 'ViewProbe'],
        ['SCREEN_PROBE', 'VIEW_PROBE'],
        ['screen probe', 'view probe'],
      ],
    },
  ],
  public: [],
}

const TREE = {
  'src/bounce/screen/gather.ts': 'export const gather = 1\n',
  'src/bounce/screen/screenProbeRays.ts':
    "import { gather } from './gather.ts'\nexport const screenProbeRays = gather\n",
  'src/frame/use.ts':
    "import { gather } from '../bounce/screen/gather.ts'\nimport { screenProbeRays } from '../bounce/screen/screenProbeRays.ts'\n",
  'docs/guide.md': 'The [gather](../src/bounce/screen/gather.ts) lives in `src/bounce/screen/`.\n',
}

test('a folder move rewrites the imports, links and paths it broke', async (t) => {
  const root = fixture(TREE)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const plan = await planRename(root, SMALL)
  assert.deepEqual(plan.repeat, [])
  applyPlan(plan)
  const read = (file: string) => readFileSync(join(root, file), 'utf8')
  assert.equal(existsSync(join(root, 'src/bounce/screen')), false)
  assert.equal(read('src/bounce/viewProbes/gather.ts'), TREE['src/bounce/screen/gather.ts'])
  assert.equal(
    read('src/bounce/viewProbes/viewProbeRays.ts'),
    "import { gather } from './gather.ts'\nexport const viewProbeRays = gather\n",
  )
  assert.equal(
    read('src/frame/use.ts'),
    "import { gather } from '../bounce/viewProbes/gather.ts'\nimport { viewProbeRays } from '../bounce/viewProbes/viewProbeRays.ts'\n",
  )
  assert.equal(
    read('docs/guide.md'),
    'The [gather](../src/bounce/viewProbes/gather.ts) lives in `src/bounce/viewProbes/`.\n',
  )
})

test('a second run changes nothing; a file merged in with old names is renamed alone', async (t) => {
  const root = fixture(TREE)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  applyPlan(await planRename(root, SMALL))
  const again = await planRename(root, SMALL)
  assert.deepEqual([again.moves, again.edits, again.blocked, again.repeat], [[], [], [], []])
  const late = "import { screenProbeRays } from '../bounce/screen/screenProbeRays.ts'\n"
  writeFileSync(join(root, 'src/frame/late.ts'), late)
  execFileSync('git', ['add', '-A'], { cwd: root })
  const merged = await planRename(root, SMALL)
  assert.deepEqual(merged.moves, [])
  assert.deepEqual(
    merged.edits.map((edit) => [edit.from, edit.text]),
    [
      [
        'src/frame/late.ts',
        "import { viewProbeRays } from '../bounce/viewProbes/viewProbeRays.ts'\n",
      ],
    ],
  )
})

/** A map that keeps a cooked format: the compiler's crate and the contract it prints untouched, the
 *  product's file name everywhere, the manifest's section name in its reader. */
const COOKED: RenameMap = {
  contentRoots: ['crate/', 'src/', 'docs/'],
  contentTypes: ['.rs', '.ts', '.md'],
  exclude: {
    paths: ['crate/', 'src/abi.ts'],
    keys: ['meshCards.bin', { key: 'meshCards', in: ['src/cards/load.ts'] }],
  },
  folders: [['crate/src/card_representation', 'crate/src/imprint_representation']],
  files: [],
  keep: [],
  identifiers: [
    {
      term: 'card',
      forms: [
        ['meshCard', 'meshImprint'],
        ['MESH_CARD', 'MESH_IMPRINT'],
        ['card', 'imprint'],
        ['Card', 'Imprint'],
      ],
    },
  ],
  public: [],
}

const COOKED_TREE = {
  'crate/src/card_representation/encode.rs':
    '/// The `meshCards` section.\npub fn report(cards: &[Card]) -> Value {\n' +
    '    json!({"meshCards": {"file": "meshCards.bin", "cards": cards.len()}})\n}\n',
  'src/abi.ts': "export const MESH_CARDS_FILE = 'meshCards.bin'\n",
  'src/cards/load.ts':
    "import { MESH_CARDS_FILE } from '../abi.ts'\n" +
    "// The manifest's `meshCards` section names `meshCards.bin`.\n" +
    "export const loadCards = (m: object) => [m['meshCards'], MESH_CARDS_FILE]\n",
  'src/frame.ts': 'export const meshCards: string[] = []\n',
  'docs/cards.md': 'The cards of `meshCards.bin`.\n',
}

test('an excluded Rust file, the names of an excluded module and a serde key stay', async (t) => {
  const root = fixture(COOKED_TREE)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const plan = await planRename(root, COOKED)
  assert.deepEqual([plan.repeat, plan.blocked], [[], []])
  assert.deepEqual([...plan.kept].sort(), ['MESH_CARDS_FILE', 'meshCards.bin'])
  applyPlan(plan)
  const read = (file: string) => readFileSync(join(root, file), 'utf8')
  const rust = 'crate/src/card_representation/encode.rs'
  assert.equal(read(rust), COOKED_TREE[rust])
  assert.equal(existsSync(join(root, 'crate/src/imprint_representation')), false)
  assert.equal(read('src/abi.ts'), COOKED_TREE['src/abi.ts'])
  assert.equal(
    read('src/imprints/load.ts'),
    "import { MESH_CARDS_FILE } from '../abi.ts'\n" +
      "// The manifest's `meshCards` section names `meshCards.bin`.\n" +
      "export const loadImprints = (m: object) => [m['meshCards'], MESH_CARDS_FILE]\n",
  )
  assert.equal(read('src/frame.ts'), 'export const meshImprints: string[] = []\n')
  assert.equal(read('docs/imprints.md'), 'The imprints of `meshCards.bin`.\n')
  const again = await planRename(root, COOKED)
  assert.deepEqual([again.moves, again.edits, again.repeat], [[], [], []])
})

test('the delta holds every name the load-time migration renames and every name only written', async (t) => {
  const table = 'packages/sdk-core/src/contracts/renamedNames.ts'
  // The one setting key the fixture's families hold: every other row of `RENAMED.key` is a field.
  const settingKey = 'contactShadowMaxLights'
  const root = fixture({
    ...TREE,
    'package.json': '{ "type": "module" }\n',
    [table]: readFileSync(join(import.meta.dirname, '../..', table), 'utf8'),
    'packages/sdk-core/src/runtime/settingFamilies.ts': `export const SETTING_FAMILIES = { shadows: { rules: { ${settingKey}: 8 } } }\n`,
  })
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const delta = await publicDelta(await planRename(root, SMALL))
  const written = readFileSync(writeDelta(root, delta), 'utf8')
  const sections = new Map<string, Set<string>>()
  for (const part of written.split(/^## /m).slice(1)) {
    const rows = [...part.matchAll(/^\| `(.+?)` \| `(.+?)` \|$/gm)]
    sections.set(part.slice(0, part.indexOf(' (')), new Set(rows.map(([, a, b]) => `${a} -> ${b}`)))
  }
  const holds = (kind: string, from: string, to: string) =>
    assert.ok(sections.get(kind)?.has(`${from} -> ${to}`), `${kind}: ${from} -> ${to}`)
  for (const [kind, names] of Object.entries(RENAMED))
    for (const [from, to] of Object.entries(names)) {
      const field = to === settingKey ? 'setting key' : 'object field'
      holds(kind === 'key' ? field : TABLE_KINDS[kind]!, from, to)
    }
  for (const [field, values] of Object.entries(RENAMED_VALUES))
    for (const [from, to] of Object.entries(values))
      holds('setting value', `${field}: ${from}`, `${field}: ${to}`)
  for (const [from, to] of Object.entries(OUTPUT_ONLY)) holds('output only', from, to)
  for (const [from, to] of Object.entries(SDK_EXPORTS)) holds('SDK export', from, to)
})

test('the committed delta is in its writer’s own form: a run of the rename churns none of it', (t) => {
  const committed = readFileSync(join(import.meta.dirname, 'public-delta.md'), 'utf8')
  const rows: PublicName[] = []
  let kind = ''
  for (const line of committed.split('\n')) {
    kind = /^## (.+) \(\d+\)$/.exec(line)?.[1] ?? kind
    // A row read padded too, as a formatter leaves it: what the writer would write back unpadded.
    const row = /^\| `(.+?)` +\| `(.+?)` +\|$/.exec(line)
    if (row) rows.push({ kind, from: row[1]!, to: row[2]! })
  }
  const head = committed.slice(0, committed.indexOf('\n## '))
  const notes = [...head.matchAll(/^- (.+)$/gm)].map(([, note]) => note!)
  const root = mkdtempSync(join(tmpdir(), 'public-delta-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  assert.ok(rows.length > 700, `${rows.length} rows`)
  assert.equal(readFileSync(writeDelta(root, { rows, notes }), 'utf8'), committed)
})

test("a rename leaves a linked library's name the gate takes for ours in a comment", async (t) => {
  const kept = '// the step returns its `EPhysicsUpdateError` bits\n'
  const root = fixture({ 'src/step.ts': kept, 'src/turn.ts': '// as `FQuat::Slerp` turns\n' })
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const plan = await planRename(root, SMALL)
  assert.deepEqual(
    plan.edits.map((edit) => edit.from),
    ['src/turn.ts'],
  )
})
