import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { applyPlan, planRename } from './rename-own-names.ts'
import { loadMap, type PublicName, type RenameMap } from './rename-map.ts'
import { withoutCitations } from './rename-regions.ts'
import { knownNames, regionsOf } from '../check/cited-symbols.ts'
import { compileMatcher, renameText } from './rename-text.ts'
import { OUTPUT_ONLY, SDK_EXPORTS, TABLE_KINDS } from './rename-delta-names.ts'
import { publicDelta, writeDelta } from './rename-report.ts'
import { RENAMED, RENAMED_VALUES } from '../../packages/sdk-core/src/contracts/renamedNames.ts'

const MAP = loadMap(join(import.meta.dirname, 'own-names-map.json'))
const matcher = compileMatcher(MAP.identifiers, MAP.keep)

/** `text`, the content of `file`, through the real map's names. */
const renamed = (text: string, file = 'a.ts') =>
  renameText(matcher, text, { file }, regionsOf(text, file).prose).text

test('camel, Pascal and SCREAMING forms are renamed inside identifiers, prose as prose', () => {
  const code = [
    'const vsmPageTable = traceScreenProbes(isVSMPage, VSM_TB_ENTRY, SCREEN_PROBE_RULES)',
    'class ScreenProbeViews extends SurfaceCacheBase {}',
    "const mode = 'virtual-shadow-map-page'",
    '// the VSMs and the screen probes',
  ].join('\n')
  assert.equal(
    renamed(code),
    [
      'const pagedShadowPageTable = traceViewProbes(isPagedShadowPage, PAGED_SHADOW_THROTTLE_ENTRY, VIEW_PROBE_RULES)',
      'class ViewProbeViews extends SurfaceAtlasBase {}',
      "const mode = 'paged-shadow-map-page'",
      '// the paged shadow maps and the view probes',
    ].join('\n'),
  )
  assert.equal(renamed('fn card_representation() {}', 'a.rs'), 'fn imprint_representation() {}')
  assert.equal(renamed('pawns, Pawn, PAWN_SPEED', 'a.md'), 'avatars, Avatar, AVATAR_SPEED')
})

test('the universal words of 3D are left as they are', () => {
  const universal = [
    'clipmap shadowClipmapLevels hzb HZB_MIP hzbOcclusion froxel FROXEL_TILE_SIZE',
    'finalGather final gather finalGatherAlgorithm bentNormal skyLight hairStrands',
    'lightShafts hlod radiosity reservoir ReSTIR distanceField virtualTexture shadowCascades',
  ].join('\n')
  assert.equal(renamed(universal), universal)
  assert.equal(renamed(universal, 'a.md'), universal)
})

test('a term inside an unrelated word is no term', () => {
  const words =
    'spawn spawns respawned Spawner SPAWN_RATE vsMain hvsmooth obvsm discard Wildcard cardboard'
  assert.equal(renamed(words), words)
  assert.equal(renamed('ImpostorCard'), 'ImpostorCard')
})

test("a renamed setting key's Pascal, SCREAMING and snake forms follow it, and a longer key holding it keeps its name", () => {
  const code = [
    'setLightingDataFormat: FamilyWriter<LightingDataFormatOptions>',
    'readSetting(LIGHTING_DATA_FORMAT_RULES, DEFAULT_DEPTH_BUCKETS_MIN_Z, setDepthBucketing)',
    "settingTool('trillion3d_set_lighting_data_format')",
    'const params: RenderCurveParams = RENDER_CURVE_PARAMS_WGSL',
  ].join('\n')
  assert.equal(
    renamed(code),
    [
      'setLightDataPacking: FamilyWriter<LightDataPackingOptions>',
      'readSetting(LIGHT_DATA_PACKING_RULES, DEFAULT_DEPTH_BINS_MIN_Z, setDepthBinning)',
      "settingTool('trillion3d_set_light_data_packing')",
      'const params: CurveDrawingParams = CURVE_DRAWING_PARAMS_WGSL',
    ].join('\n'),
  )
  assert.equal(
    renamed('let on = read.boolean(ALLOW_ASSEMBLIES_SETTING); build.allow_assemblies = on', 'a.rs'),
    'let on = read.boolean(ALLOW_MESH_ASSEMBLIES_SETTING); build.allow_mesh_assemblies = on',
  )
  const others = [
    'translucentBounceLightingDataFormat TRANSLUCENT_BOUNCE_LIGHTING_DATA_FORMATS',
    'sampledLightsDebugCursorX motionBlurTargetFpsOverride',
    'reducedOcclusionQueries MOTION_BLUR_SCATTER',
  ].join('\n')
  assert.equal(renamed(others), others)
})

test('two tokens of code parted by a space or a line break are no prose term', () => {
  const code = [
    '  function make(): SceneMaterial',
    '  function make(): Promise<SceneMaterial>',
    '  function make(): SceneMaterial | undefined',
  ].join('\n')
  assert.equal(renamed(code), code)
  assert.equal(
    renamed('// a light\n// function drawn'),
    '// a light\n// pattern drawn',
    'a comment line broken in the term is prose',
  )
  assert.equal(
    renamed("const code = 'light-function-refused'"),
    "const code = 'light-pattern-refused'",
  )
})

test('a minus before or after a name in code is no kebab name', () => {
  const code = [
    ' var delta=(current-previous.value)*(1.0-vsmHistoryBlend());',
    ' let localPosition=pixelPos-vsmMarking.viewRectMin;',
    ' return clip.z-vsmDrawDepth(raw)/clip.w;',
    ' let radius=((sceneDepth-vsm.dofFocus)/sceneDepth)*vsm.dofInfinity;',
    ' let lift=clip.z-vsm;',
  ].join('\n')
  assert.equal(
    renamed(code),
    [
      ' var delta=(current-previous.value)*(1.0-pagedShadowHistoryBlend());',
      ' let localPosition=pixelPos-pagedShadowMarking.viewRectMin;',
      ' return clip.z-pagedShadowDrawDepth(raw)/clip.w;',
      ' let radius=((sceneDepth-pagedShadow.dofFocus)/sceneDepth)*pagedShadow.dofInfinity;',
      ' let lift=clip.z-pagedShadow;',
    ].join('\n'),
  )
  assert.equal(renamed("const view = 'vsm-overdraw'"), "const view = 'paged-shadow-overdraw'")
  assert.equal(renamed("const view = 'mode-vsm'"), "const view = 'mode-paged-shadow'")
  assert.equal(
    renamed('fn vsm_pages(a_vsm: u32) {}', 'a.rs'),
    'fn paged_shadow_pages(a_paged_shadow: u32) {}',
  )
})

test('a name joined by a dot is code even in a sentence: a label, a key, a member', () => {
  const sentences = [
    "const found = find(['vsm.render.raster *', 'no such pass'])",
    "  'pass.vsm castDiff': word('VSM caster changes'),",
    "const line = 'const filling = shadowsFill(rt.lights.vsm, id)'",
    '// the lanes the mask keeps (vsm.onePassMaxLights), one sample of the VSM.',
  ].join('\n')
  assert.equal(
    renamed(sentences),
    [
      "const found = find(['pagedShadow.render.raster *', 'no such pass'])",
      "  'pass.pagedShadow castDiff': word('paged shadow map caster changes'),",
      "const line = 'const filling = shadowsFill(rt.lights.pagedShadow, id)'",
      '// the lanes the mask keeps (pagedShadow.onePassMaxLights), one sample of the paged shadow map.',
    ].join('\n'),
  )
  assert.equal(
    renamed("const writes = ['src/modules/shadows/vsm/froxel/froxelMarking.ts st.mark']"),
    "const writes = ['src/modules/shadows/pagedShadow/froxel/froxelMarking.ts st.mark']",
    'a folder of a path in a sentence is code',
  )
  assert.equal(renamed('// the VSM/CSM split'), '// the paged shadow map/CSM split')
  assert.equal(
    renamed('[sdk/sequencer.md](sdk/sequencer.md): the player', 'a.md'),
    '[sdk/sequence-player.md](sdk/sequence-player.md): the player',
    "a Markdown file's name is in kebab case wherever it is cited",
  )
})

test('an article follows the first sound of the word the rename gives', () => {
  assert.equal(
    renamed('// a pawn and A pawn, an apple, a card'),
    '// an avatar and An avatar, an apple, an imprint',
  )
  assert.equal(renamed('// an irradiance field'), '// a diffuse grid')
  assert.equal(
    renamed('A pawn walks. A card is a `card`.', 'a.md'),
    'An avatar walks. An imprint is an `imprint`.',
  )
  assert.equal(renamed('A CARD: the pages', 'a.md'), 'AN IMPRINT: the pages', 'a title in capitals')
  assert.equal(
    renamed("refuse('a card of negative extent')"),
    "refuse('an imprint of negative extent')",
  )
  assert.equal(
    renamed('/** what a\n *  pawn holds */'),
    '/** what an\n *  avatar holds */',
    'across a line of the comment',
  )
  // A word whose first sound stays keeps its article, a word ending in `a` is none, and a name of
  // code that ends a line above a comment is no article.
  assert.equal(renamed('// a screen probe'), '// a view probe')
  assert.equal(renamed('// data pawn'), '// data avatar')
  assert.equal(renamed('const x = a\n// pawn'), 'const x = a\n// avatar')
})

test('a word the rename would write twice is written once; one the text held twice stays', () => {
  // The new name's last word is the word the text goes on with...
  assert.equal(renamed('// the surface cache atlas'), '// the surface atlas')
  assert.equal(renamed('const surfaceCacheAtlasSize = 1'), 'const surfaceAtlasSize = 1')
  assert.equal(renamed("const view = 'surface-cache-atlas'"), "const view = 'surface-atlas'")
  assert.equal(renamed('SHADOW_VSM_MAPS'), 'SHADOW_PAGED_MAPS', 'its plural carried')
  // ...or its first word is the word the text stands after.
  assert.equal(renamed('screenProbeRadianceCacheTiles'), 'viewProbeCacheTiles')
  assert.equal(renamed('SCREEN_PROBE_RADIANCE_CACHE_TILES'), 'VIEW_PROBE_CACHE_TILES')
  assert.equal(renamed('// the screen probe radiance cache'), '// the view probe cache')
  // A doubling the old name already had is no word the rename wrote.
  assert.equal(renamed('type GlobalDistanceFieldField = 1'), 'type WorldFieldField = 1')
})

test('a term kept to some folders renames a file its move takes there, in the same pass', () => {
  const scoped = compileMatcher([{ term: 'uniform', only: ['new/'], forms: [['tv', 'lv']] }])
  const text = "const eye = 'tv.eye.xyz'"
  const at = (file: string, next?: string) => renameText(scoped, text, { file, next }).text
  assert.equal(at('old/a.ts', 'new/a.ts'), "const eye = 'lv.eye.xyz'", 'moved into the folder')
  assert.equal(at('new/a.ts'), "const eye = 'lv.eye.xyz'", 'already there')
  assert.equal(at('new/a.ts', 'old/a.ts'), "const eye = 'lv.eye.xyz'", 'moved out of it')
  assert.equal(at('old/a.ts', 'other/a.ts'), text, 'never under it')
})

test("a folder moved among the GPU proofs takes their folders' kebab name", () => {
  // The proofs' convention (`bench/dawn/proofs.test.ts`): `tests/gpu/<area>/`, the area in kebab
  // case.
  for (const [, to] of MAP.folders)
    if (to.startsWith('tests/gpu/')) assert.match(to, /^tests\/gpu\/[a-z0-9-]+(\/[a-z0-9-]+)*$/)
})

test('a citation of another engine is deleted from a comment, a name of ours kept', () => {
  const known = { basenames: new Set(['SpringPart.h']), declared: new Set(['FieldKit']) }
  const cases = [
    ['// Two levels, as it does (`ShadowSetup.cpp:3346`).', '// Two levels, as it does.'],
    ['// `FQuat::Slerp` turns the shorter way', '// turns the shorter way'],
    ['// as `SpringPart.h` and `FieldKit` say', '// as `SpringPart.h` and `FieldKit` say'],
  ]
  for (const [comment, expected] of cases)
    assert.equal(withoutCitations(comment!, known).text, expected)
})

test("a name of ours shaped as another engine's flag or class is no citation: a parameter, a field, a model", () => {
  const code =
    'export const dot = (a: number[], b: number[], aAt = 0, bAt = 0) => a[aAt]! * b[bAt]!\n'
  const known = knownNames(tmpdir(), ['a.ts'], new Map([['a.ts', code]]), [])
  const comment = '// read at `aAt` and `bAt`, as `bUseFlag` and `FQuat` would not'
  assert.equal(
    withoutCitations(comment, known).text,
    '// read at `aAt` and `bAt`, as and would not',
  )
})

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
