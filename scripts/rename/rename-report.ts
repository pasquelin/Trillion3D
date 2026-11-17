// What `rename-own-names.ts` prints and writes: each step's counts, the map's entries this tree
// gives nothing to, the names two old ones would share, the public names old -> new
// (`public-delta.md`), and the own-names gate's count before and after, read with the gate's own
// functions on the renamed texts.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { renameText } from './rename-text.ts'
import { exportedNames } from './rename-kept.ts'
import { importFrom, NEVER, type Edit, type Plan, type PublicName } from './rename-map.ts'

/** The public names that change, and why a source of them could not be read. */
export type Delta = { rows: PublicName[]; notes: string[] }

const SETTINGS = 'packages/sdk-core/src/runtime/settingFamilies.ts'
const MODULES = 'packages/sdk-core/src/modules/table.ts'
const DIAGNOSTICS = 'packages/sdk-core/src/diagnostic/views.ts'
const RENAMED_NAMES = 'packages/sdk-core/src/contracts/renamedNames.ts'
const SDK = /^packages\/sdk\/.*\.m?ts$/

/** The names the engine only writes (a metric, an event's field), old -> new: nothing translates
 *  them at load, as `RENAMED_NAMES` does what a page sends or a file holds. */
export const OUTPUT_ONLY: Readonly<Record<string, string>> = {
  reflectionCaptured: 'cubeCaptured',
  shadowVsm: 'shadowPagedMap',
  shadowVsmFreePages: 'shadowPagedMapFreePages',
  shadowVsmInvalidationMs: 'shadowPagedMapInvalidationMs',
  shadowVsmLights: 'shadowPagedMapLights',
  shadowVsmLodBias: 'shadowPagedMapLodBias',
  shadowVsmMaps: 'shadowPagedMapCount',
  shadowVsmMarkingMs: 'shadowPagedMapMarkingMs',
  shadowVsmOverflowFlags: 'shadowPagedMapOverflowFlags',
  shadowVsmPageManagementMs: 'shadowPagedMapPageManagementMs',
  shadowVsmPagesAllocated: 'shadowPagedMapPagesAllocated',
  shadowVsmPagesCached: 'shadowPagedMapPagesCached',
  shadowVsmPagesEmpty: 'shadowPagedMapPagesEmpty',
  shadowVsmPagesRendered: 'shadowPagedMapPagesRendered',
  shadowVsmPagesRequested: 'shadowPagedMapPagesRequested',
  shadowVsmPagesWpoConsidered: 'shadowPagedMapPagesWpoConsidered',
  shadowVsmProjectionMs: 'shadowPagedMapProjectionMs',
  shadowVsmProjectionPasses: 'shadowPagedMapProjectionPasses',
  shadowVsmRenderMs: 'shadowPagedMapRenderMs',
  shadowVsmRootsBoxed: 'shadowPagedMapRootsBoxed',
  shadowVsmRootsNoted: 'shadowPagedMapRootsNoted',
}

/** The SDK facade's exports the rename changed that the map's `public` does not name: a tree before
 *  the rename shows them (`exportedNames`), a renamed one no longer does. */
export const SDK_EXPORTS: Readonly<Record<string, string>> = {
  CINE_CAMERA_SCHEMA: 'FILM_CAMERA_SCHEMA',
  CineCameraOptions: 'FilmCameraOptions',
  CustomDepthStencilWriteMask: 'MarkedDepthStencilWriteMask',
  DEFAULT_TRANSLUCENCY_LIGHTING: 'DEFAULT_LIT_FROM',
  GraphBlendSpace: 'GraphBlendGrid',
  HETEROGENEOUS_VOLUME_GRID_VIEWS: 'DENSITY_VOLUME_GRID_VIEWS',
  HeterogeneousVolumeGridView: 'DensityVolumeGridView',
  importedTranslucencyLighting: 'importedLitFrom',
  LightingChannels: 'LightGroups',
  LocalFogVolume: 'FogSphere',
  LocalFogVolumeSettings: 'FogSphereSettings',
  Pawn: 'Avatar',
  PawnCameraControls: 'AvatarCameraControls',
  PawnInput: 'AvatarInput',
  PawnTarget: 'AvatarTarget',
  ReferenceMode: 'ExactMode',
  ReflectionCapture: 'CubeCapture',
  ReflectionCaptureSettings: 'CubeCaptureSettings',
  ReflectionCaptureShape: 'CubeCaptureShape',
  SPRING_ARM_SCHEMA: 'ARM_CAMERA_SCHEMA',
  translucencyLighting: 'litFrom',
  TranslucencyLighting: 'LitFrom',
  VIRTUAL_SHADOW_MAP_VIEWS: 'PAGED_SHADOW_MAP_VIEWS',
  WorldPartition: 'WorldGrid',
}

/** The section each table of `RENAMED_NAMES` is written under; its `key` table is split apart, a
 *  setting key where a family's rules name it, an object field elsewhere. */
export const TABLE_KINDS: Readonly<Record<string, string>> = {
  family: 'setting family',
  module: 'module',
  diagnosticMode: 'diagnostic mode',
  materialDomain: 'material kind and graph domain',
  sceneTexture: 'scene texture',
  collisionProfile: 'collision profile',
  collisionChannel: 'collision channel',
}

/** The sections only the load-time table and `OUTPUT_ONLY` give, written in this order after
 *  those the tree's names give too, with the line that says how to read each, if it needs one. */
const LATER_SECTIONS: Readonly<Record<string, string>> = {
  'object field': '',
  'setting value':
    "A value is read under its field's new name: `field: old value` becomes `field: new value`.",
  'material kind and graph domain': '',
  'scene texture': '',
  'collision profile': '',
  'collision channel': '',
  'output only':
    'Nothing translates an output: a page reading one of these must change its code to the new name.',
}
const LATER = Object.keys(LATER_SECTIONS)

/** Every public name the run changes: the setting families and keys, the modules, the diagnostic
 *  modes, the SDK facade's exports, read from the tree before the rename (`SDK_EXPORTS` too, which a
 *  renamed tree no longer shows); every name the load-time
 *  migration renames (`RENAMED_NAMES`), which a tree renamed already no longer shows; the names
 *  only written (`OUTPUT_ONLY`); and the map's own. */
export async function publicDelta(plan: Plan): Promise<Delta> {
  const rows = new Map<string, PublicName>()
  const notes: string[] = []
  const set = (kind: string, from: string, to: string) =>
    rows.set(`${kind}\0${from}`, { kind, from, to })
  const add = (kind: string, from: string) => {
    const to = renameText(plan.matcher, from, { file: 'public' }).text
    if (to !== from && !plan.kept.has(from)) set(kind, from, to)
  }
  const read = async (file: string, name: string) => {
    const value = (await importFrom(plan.root, file))?.[name]
    if (value === undefined) notes.push(`\`${file}\` did not load: its \`${name}\` is not listed.`)
    return value
  }
  const families = (await read(SETTINGS, 'SETTING_FAMILIES')) as Record<string, { rules: object }>
  const settingKeys = new Set<string>()
  for (const [family, { rules }] of Object.entries(families ?? {})) {
    add('setting family', family)
    for (const key of Object.keys(rules)) {
      settingKeys.add(key)
      add('setting key', key)
    }
  }
  const modules = (await read(MODULES, 'ENGINE_MODULES')) as { name: string }[] | undefined
  for (const { name } of modules ?? []) add('module', name)
  const modes = (await read(DIAGNOSTICS, 'DIAGNOSTICS')) as object | undefined
  for (const mode of Object.keys(modes ?? {})) add('diagnostic mode', mode)
  for (const [file, text] of plan.texts)
    if (SDK.test(file)) for (const name of exportedNames(text)) add('SDK export', name)
  for (const [from, to] of Object.entries(SDK_EXPORTS)) set('SDK export', from, to)
  type Table = Record<string, Record<string, string>>
  const tables = ((await read(RENAMED_NAMES, 'RENAMED')) ?? {}) as Table
  for (const [table, names] of Object.entries(tables))
    for (const [from, to] of Object.entries(names)) {
      const field = settingKeys.has(from) || settingKeys.has(to) ? 'setting key' : 'object field'
      set(table === 'key' ? field : (TABLE_KINDS[table] ?? table), from, to)
    }
  const values = ((await read(RENAMED_NAMES, 'RENAMED_VALUES')) ?? {}) as Table
  for (const [field, renamed] of Object.entries(values))
    for (const [from, to] of Object.entries(renamed))
      set('setting value', `${field}: ${from}`, `${field}: ${to}`)
  for (const [from, to] of Object.entries(OUTPUT_ONLY)) set('output only', from, to)
  for (const name of plan.map.public) rows.set(`${name.kind}\0${name.from}`, name)
  const sorted = [...rows.values()].sort(
    (a, b) =>
      LATER.indexOf(a.kind) - LATER.indexOf(b.kind) ||
      a.kind.localeCompare(b.kind) ||
      a.from.localeCompare(b.from),
  )
  return { rows: sorted, notes }
}

/** Writes `delta` to `scripts/rename/public-delta.md` of `root`, and says where. */
export function writeDelta(root: string, delta: Delta) {
  const lines = [
    '# Public names the own-names rename changes',
    '',
    'Written by `scripts/rename/rename-own-names.ts`: every public name of the engine, old -> new,',
    'for the site and the editor to follow in the same merge.',
  ]
  for (const note of delta.notes) lines.push('', `- ${note}`)
  for (const kind of [...new Set(delta.rows.map((row) => row.kind))]) {
    const rows = delta.rows.filter((row) => row.kind === kind)
    lines.push('', `## ${kind} (${rows.length})`, '')
    if (LATER_SECTIONS[kind]) lines.push(LATER_SECTIONS[kind], '')
    lines.push('| Old | New |', '| --- | --- |')
    for (const { from, to } of rows) lines.push(`| \`${from}\` | \`${to}\` |`)
  }
  const file = join(root, 'scripts/rename/public-delta.md')
  mkdirSync(posix.dirname(file), { recursive: true })
  writeFileSync(file, `${lines.join('\n')}\n`)
  return file
}

/** The identifiers two old names would share after the rename, or an old one already holds:
 *  `old, old -> new`, the names kept for the cooked formats apart. In a tree renamed in part, a
 *  name and its own rename both present show here too. */
export function collisions(plan: Plan) {
  const tokens = new Set<string>()
  for (const text of plan.texts.values())
    for (const [token] of text.matchAll(/[A-Za-z_$][\w$]*/g))
      if (/[A-Z_0-9]/.test(token) && !plan.kept.has(token)) tokens.add(token)
  const into = new Map<string, string[]>()
  for (const token of tokens) {
    const next = renameText(plan.matcher, token, { file: '' }).text
    into.set(next, [...(into.get(next) ?? []), token])
  }
  return [...into]
    .filter(([next, olds]) => olds.length > 1 && olds.some((old) => old !== next))
    .map(([next, olds]) => `${olds.sort().join(', ')} -> ${next}`)
    .sort()
}

type Hit = { file: string; line: number; term: string; context: string }
type Gate = {
  ownNameHits: (file: string, text: string) => Hit[]
  pathHits: (files: readonly string[]) => Hit[]
  allow: (hits: readonly Hit[], allowed?: readonly object[]) => { kept: Hit[] }
}

/** What the own-names gate reads, as it reads it. */
const GATE_ROOT = /^(?:packages|scripts|tests|bench|docs)\//
const GATE_TYPE = /\.(?:[cm]?ts|wgsl|rs|cpp|cc|hpp|h|md|json)$/
const VENDORED = /^packages\/asset-compiler-rust\/vendor\//
const OWN = 'scripts/rename/'
const counted = (file: string) =>
  GATE_ROOT.test(file) &&
  GATE_TYPE.test(file) &&
  !VENDORED.test(file) &&
  !NEVER.includes(file) &&
  !file.startsWith(OWN)

/** The gate's hits on the tree before and after the run (this script's own folder left out), or
 *  null where the tree has no gate. */
async function projectGate(plan: Plan) {
  const gate = (await importFrom(plan.root, 'scripts/check/check-own-names.ts')) as Gate | null
  if (!gate?.ownNameHits) return null
  const edits = new Map(plan.edits.map((edit) => [edit.from, edit]))
  const moved = new Map(plan.moves)
  const files = plan.files.filter((file) => !file.startsWith(OWN))
  const before = gate.pathHits(files)
  const after = gate.pathHits(files.map((file) => moved.get(file) ?? file))
  for (const [file, text] of plan.texts) {
    if (!counted(file)) continue
    const edit = edits.get(file)
    before.push(...gate.ownNameHits(file, text))
    after.push(...gate.ownNameHits(edit?.to ?? file, edit?.text ?? text))
  }
  const allowedAfter = plan.allowed.map((entry) => ({ ...entry, file: plan.rename(entry.file) }))
  return {
    before: gate.allow(before, plan.allowed).kept,
    after: gate.allow(after, allowedAfter).kept,
  }
}

type Step = 'citations' | 'specs' | 'repoPaths' | 'partial' | 'names'

const total = (edits: readonly Edit[], key: Step) => {
  const touched = edits.filter((edit) => edit[key] > 0)
  return `${touched.reduce((n, edit) => n + edit[key], 0)} in ${touched.length} files`
}

const byTerm = (hits: readonly Hit[]) => {
  const terms = new Map<string, number>()
  for (const { term } of hits) terms.set(term, (terms.get(term) ?? 0) + 1)
  return [...terms].sort((a, b) => b[1] - a[1])
}

/** The detail `--list <what>` asks for. */
function detail(plan: Plan, delta: Delta, clashes: readonly string[], what: string) {
  const perFile = (key: Step) =>
    plan.edits.filter((edit) => edit[key] > 0).map((edit) => `${edit.from}: ${edit[key]}`)
  const paths = (edit: Edit) =>
    `${edit.from}: ${edit.specs} relative, ${edit.repoPaths} rooted, ${edit.partial} partial`
  const lists: Record<string, () => string[]> = {
    moves: () => plan.moves.map(([from, to]) => `${from} -> ${to}`),
    names: () => perFile('names'),
    paths: () => plan.edits.filter((edit) => edit.specs + edit.repoPaths + edit.partial).map(paths),
    citations: () => perFile('citations'),
    unmatched: () => plan.unmatched,
    collisions: () => [...clashes],
    kept: () => [...plan.kept].sort(),
    public: () => delta.rows.map(({ kind, from, to }) => `${kind}: ${from} -> ${to}`),
  }
  return lists[what]?.() ?? [`--list takes ${Object.keys(lists).join(', ')}, residue.`]
}

/** Prints what the run does (or would, `dryRun`), each step counted, and the `list` asked for. */
export async function printPlan(
  plan: Plan,
  delta: Delta,
  options: { dryRun: boolean; list?: string; gate: boolean },
) {
  const say = (line = '') => console.log(line)
  const folders = new Set(plan.moves.map(([a, b]) => `${posix.dirname(a)}>${posix.dirname(b)}`))
  const clashes = collisions(plan)
  const sum = (key: Step) => total(plan.edits, key)
  say(`${options.dryRun ? 'Dry run, nothing changed' : 'Rename'}: ${plan.root}`)
  say(`1. Moves: ${plan.moves.length} files from ${folders.size} folders.`)
  for (const line of plan.blocked) say(`   refused: ${line}`)
  say(`2. Names: ${sum('names')}; citations deleted: ${sum('citations')}.`)
  for (const [term, n] of [...plan.terms].sort((a, b) => b[1] - a[1])) say(`   ${n}\t${term}`)
  say(`3. Paths: relative ${sum('specs')}; rooted ${sum('repoPaths')}; partial ${sum('partial')}.`)
  const { paths, keys } = plan.map.exclude
  const scoped = keys.filter((key) => typeof key !== 'string').length
  say(
    `Kept for the cooked formats: ${paths.length} paths, ${plan.kept.size} names, ${scoped} scoped.`,
  )
  say(`Map entries this tree gives nothing to rename, skipped: ${plan.unmatched.length}.`)
  for (const line of plan.unmatched) say(`   ${line}`)
  const repeat = plan.repeat.slice(0, 20).join(', ')
  say(`A second pass would change: ${plan.repeat.length ? repeat : 'nothing'}.`)
  say(`Names two old ones would share (warnings, --list collisions): ${clashes.length}.`)
  for (const line of clashes.slice(0, 20)) say(`   ${line}`)
  say(`Public names that change: ${delta.rows.length}.`)
  for (const note of delta.notes) say(`   ${note}`)
  for (const { file } of plan.allowed)
    if (plan.rename(file) !== file)
      say(`   ALLOWED entry to move by hand: ${file} -> ${plan.rename(file)}`)
  const gate = options.gate || options.list === 'residue' ? await projectGate(plan) : null
  if (gate) {
    say(`Own-names gate, registry apart: ${gate.before.length} before, ${gate.after.length} after.`)
    for (const [term, n] of byTerm(gate.after)) say(`   ${n}\t${term}`)
  }
  if (!options.list) return
  say()
  if (options.list === 'residue')
    for (const hit of gate?.after ?? []) say(`${hit.file}:${hit.line}: ${hit.term}: ${hit.context}`)
  else for (const line of detail(plan, delta, clashes, options.list)) say(line)
}
