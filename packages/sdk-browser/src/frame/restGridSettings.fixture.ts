// THE REST GRID'S SETTINGS: every setting of every family the rule table holds (`SETTING_FAMILIES`),
// read from the table — a family or a setting added tomorrow is swept as it is written —, written
// through the session's own setter (`createExplorerRuleApi`) into its tracked context: another value
// than the one held draws every view at the next tick and each rests within K, raised by the settle
// the setting's meaning bounds (R2), or, where its meaning says the image then animates, every view
// is drawn at every tick for that alone (RA, `restGridDeclared.fixture.ts`); the same value again
// draws nothing (R3), or nothing but the animation (RA); the value held before is always written
// back, whatever the world was doing, and rests (R2). A setting that leaves the world drawing is red
// once: its family is written back to the opening values, and if the world still draws a fresh
// session is opened in its place; a world that still draws right after a fresh opening ends the part
// on one line. On two views of two sizes, no temporal pass, no screen probes and no reflections'
// history (their histories would make each row a hundred images long — the reflections' forgets a
// change in 70 images, `reflectionImagesToForget` —: the families of R1 and R2 hold them, and each
// one's own switch is written in its row here), opaque members and a sorted pane under a sun. The
// sweep is cut into `SETTING_PARTS` parts, one test file each.
import type { TestContext } from 'node:test'
import { SETTING_FAMILIES, type FamilyName } from '../../../sdk-core/src/runtime/settingFamilies.ts'
import {
  decidedAtOpen,
  settingFits,
  type SettingRule,
} from '../../../sdk-core/src/contracts/settingRules.ts'
import { resolvedFamilies } from '../session/engine/familySettings.ts'
import { settingSetter } from './restGridSession.fixture.ts'
import { addSide, drawBeside, openGrid, type Grid } from './restGrid.fixture.ts'
import { imagesToRest } from './restGridHorizons.fixture.ts'
import {
  REST_MARGIN,
  assertGrid,
  gridRow,
  leftOut,
  observe,
  rowOf,
  told,
  type GridRow,
} from './restGridRows.fixture.ts'
import { animatedRow, changeRow, noOpRow, openedRow } from './restGridCases.fixture.ts'
import { declaredOf, declaredRow, type Held } from './restGridDeclared.fixture.ts'
import { gridTest } from './restGridRun.fixture.ts'
import { MEMBERS, SUN, gridScene } from './restGridScenes.fixture.ts'
import { maxOf } from '../../../math/src/sequence/lists.ts'

/** The test files the sweep is cut into, each a run of the table's settings in its order: about
 *  150 settings a part, some 45 ticks a setting, near a minute a part. */
const SETTING_PARTS = 12
/** The ticks every view stays still after a write to count as resting. */
const SETTING_TICKS = 6
/** What every grid of the sweep opens with: no screen probes, no reflections' history; a path
 *  tracer, once a row turns it on, gathering 16 samples a pixel, its declared settle 17 images and
 *  not 2,049. */
const OPENED = {
  screenProbes: 'off',
  reflectionTemporal: false,
  pathTracingSamplesPerPixel: 16,
}
/** What the sweep's context holds of every setting at its opening: what a family is written back to. */
const OPENING = resolvedFamilies(OPENED) as Record<string, unknown>
const OPENED_ID = "two views, no temporal pass, no screen probes, no reflections' history: opened"

/** One setting of the table: its family, its field and its rule. */
type Setting = { family: string; field: string; rule: SettingRule }

/** Every setting of every family of the rule table, in the table's order. */
const SETTINGS: Setting[] = Object.entries(SETTING_FAMILIES).flatMap(([family, { rules }]) =>
  Object.entries(rules as Record<string, SettingRule>).map(([field, rule]) => ({
    ...{ family, field, rule },
  })),
)

/** The settings of part `part` of `SETTING_PARTS`. */
function partOf(part: number) {
  const size = Math.ceil(SETTINGS.length / SETTING_PARTS)
  return SETTINGS.slice(part * size, (part + 1) * size)
}

/** A value `rule` takes besides `held`, the one the context holds: a flag turned, the next choice,
 *  the text marked, a vector moved a quarter, a number one away, else a bound, twice or half of it;
 *  `undefined` where the rule takes no other. */
function otherValue(rule: SettingRule, held: unknown): unknown {
  const fits = (value: unknown) => !Object.is(value, held) && settingFits(rule, value)
  if (rule.kind === 'flag') return !held
  if (rule.kind === 'choice') return rule.choices.find(fits)
  if (rule.kind === 'text') return `${String(held)}-other`
  if (rule.kind === 'vector') {
    const parts = held as readonly number[]
    return [0.25, -0.25].map((step) => parts.map((n) => n + step)).find(fits)
  }
  const n = held as number
  return [n + 1, n - 1, rule.range[0], rule.range[1], n * 2, n / 2].find(fits)
}

/** What `grid`'s context holds, by field. */
const contextOf = (grid: Grid) => grid.context as unknown as Record<string, unknown>

/** The writer of `setting` a page calls — the session's setter of it (`settingSetter`) —, and the
 *  value the context holds of it. */
function writerOf(grid: Grid, { family, field }: Setting) {
  const write = settingSetter(grid.session.rules, family, field)
  return { held: contextOf(grid)[field], write: (value: unknown) => () => write(value) }
}

/** What the meanings declare of `setting` written `value` on `grid` (`declaredOf`), the context
 *  read as the write leaves it. */
function declared(grid: Grid, { family, field }: Setting, value: unknown) {
  const context = contextOf(grid)
  const after: Held = (name) => (name === field ? value : context[name])
  return declaredOf(family, field, after)
}

/** `setting` written `value` as row `id`: RA where its meaning says the image then animates, R2
 *  within K and the settle its meaning bounds otherwise; at rest first unless `before` is false. */
function written(
  rows: GridRow[],
  grid: Grid,
  setting: Setting,
  id: string,
  value: unknown,
  before = true,
) {
  const write = writerOf(grid, setting).write(value)
  const { animated, settle } = declared(grid, setting, value)
  if (animated) return animatedRow(rows, grid, id, write, animated, { before })
  return changeRow(rows, grid, id, write, 'all', { window: SETTING_TICKS, settle, before })
}

/** `setting`'s value written again as row `id`: nothing but the animation where it animates the
 *  image (RA), nothing at all otherwise (R3); not played, said, where the write before did not rest. */
function writtenAgain(
  rows: GridRow[],
  grid: Grid,
  setting: Setting,
  id: string,
  value: unknown,
  first: GridRow,
) {
  const write = writerOf(grid, setting).write(value)
  const { animated } = declared(grid, setting, value)
  if (animated) return animatedRow(rows, grid, id, write, animated, { again: true })
  if (first.rested === false)
    return told(rows, leftOut(id, 'R3', 'the write before it did not rest'))
  return noOpRow(rows, grid, id, write, { window: SETTING_TICKS })
}

/** The three rows of one setting: another value, the same again, the one held before written back
 *  whatever the world was doing; one row for a setting decided at the open, which the session
 *  refuses after it, the value left: nothing drawn. Whether the world was left at rest. */
async function settingRows(rows: GridRow[], grid: Grid, setting: Setting) {
  const name = `${setting.family}.${setting.field}`
  const { held, write } = writerOf(grid, setting)
  const value = otherValue(setting.rule, held)
  if (value === undefined)
    return !!told(rows, leftOut(name, 'R2', 'its rule takes no value besides the one held'))
  const [shown, before] = [JSON.stringify(value), JSON.stringify(held)]
  if (decidedAtOpen(setting.rule) === true) {
    const refused = `${name} = ${shown}, decided at the open: refused by the session`
    const options = { window: SETTING_TICKS, rule: 'R3 (refused)' }
    const row = await noOpRow(rows, grid, refused, write(value), options)
    return row.rested !== false && !grid.unrested && !grid.stopped
  }
  const id = `${name} = ${shown}`
  const first = await written(rows, grid, setting, id, value)
  if (grid.unrested === id) {
    const reason = 'the write before it was not applied: the world did not rest before it'
    for (const after of [`${id} again`, `${name} back to ${before}`])
      told(rows, leftOut(after, '-', reason))
    return false
  }
  await writtenAgain(rows, grid, setting, `${id} again`, value, first)
  const back = await written(rows, grid, setting, `${name} back to ${before}`, held, false)
  return back.rested !== false && !grid.unrested && !grid.stopped
}

/** `family` written back to the sweep's opening values on `grid` after the row `after` left the
 *  world drawing — each setting that differs through the session's setter, as a page writes it (one
 *  decided at the open left: the session refuses it) —, the world given K, the settle the meanings
 *  bound the family's writes by and `REST_MARGIN` ticks to rest: a listed row, `rested` said. */
async function familyBack(rows: GridRow[], grid: Grid, family: string, after: string) {
  const rules = SETTING_FAMILIES[family as FamilyName].rules as Record<string, SettingRule>
  const context = contextOf(grid),
    fields = Object.keys(rules)
  const back = () => {
    for (const field of fields)
      if (decidedAtOpen(rules[field]) !== true && !sameValue(context[field], OPENING[field]))
        settingSetter(grid.session.rules, family, field)(OPENING[field])
  }
  const opening: Held = (name) => OPENING[name]
  const settle = maxOf(fields.map((field) => declaredOf(family, field, opening).settle))
  const id = `${family} written back to the sweep's opening values after "${after}" left the world drawing`
  const body = async () => {
    const within = imagesToRest(grid) + settle + REST_MARGIN
    const seen = await observe(grid, back, SETTING_TICKS, within + SETTING_TICKS)
    return rowOf(id, '-', `every view still within ${within} ticks`, seen, { listed: true })
  }
  const row = await gridRow(rows, id, body, grid, { before: false })
  if (row.rested) grid.unrested = undefined
  return row
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The sweep: its grid, and whether no setting rested on it since it was opened afresh. */
interface Sweep {
  grid: Grid
  fresh: boolean
}

/** After `setting` left the world drawing: its family written back (`familyBack`); still drawing,
 *  or the session stopped, a fresh session in its place, its opening row saying why. Whether the
 *  sweep goes on: not where the world draws on right after a fresh opening — the engine does not
 *  rest at the sweep's opening values —, the part then ending on one line, `left` settings unplayed. */
async function recovered(rows: GridRow[], sweep: Sweep, setting: Setting, left: number) {
  const name = `${setting.family}.${setting.field}`
  if (!sweep.grid.stopped && (await familyBack(rows, sweep.grid, setting.family, name)).rested)
    return true
  if (!sweep.fresh) {
    await sweep.grid.engine.dispose()
    const opened = await sweepGrid(
      rows,
      `two views opened afresh after "${name}" left the world drawing`,
    )
    Object.assign(sweep, { grid: opened.grid, fresh: true })
    if (opened.row.rested !== false) return true
  }
  told(rows, {
    ...{ id: `the part stopped after "${name}"`, rule: 'R1', red: true, listed: false },
    expected:
      "a fresh session at the sweep's opening values rests, and rests again once a family is written back",
    observed: `the world drew on twice right after a fresh opening; ${left} settings of the part not played`,
  })
  return false
}

/** R3: a setting written in a second world of the page, on the same device, drawn in the same
 *  ticks — nothing of the first world's image. */
async function secondWorldRow(rows: GridRow[], grid: Grid) {
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster()])
  const second = await openGrid(scene, {
    ...{ lights: [SUN], settings: OPENED, temporal: false, device: grid.device },
  })
  drawBeside(grid, second)
  try {
    const [first] = SETTINGS
    const { held, write } = writerOf(second, first)
    const id = `${first.family}.${first.field} written in a second world on the device`
    await noOpRow(rows, grid, id, write(otherValue(first.rule, held)))
  } finally {
    grid.beside.length = 0
    await second.engine.dispose()
  }
}

/** The sweep's grid, opened on two views at rest — no temporal pass, no screen probes, no
 *  reflections' history, opaque members and a sorted pane under a sun —, its opening the row `id`. */
async function sweepGrid(rows: GridRow[], id: string) {
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster(), MEMBERS.pane()])
  const grid = await openGrid(scene, { lights: [SUN], settings: OPENED, temporal: false })
  await addSide(grid, { temporal: false })
  return { grid, row: await openedRow(rows, grid, id) }
}

/** The sweep's part `part`: the declarations held to the meanings (`declaredRow`), its grid
 *  opened, then each of its settings' rows (`settingRows`), a setting that left the world drawing
 *  followed by its recovery (`recovered`); the first part also writes a setting in a second world.
 *  The file's last line says its rows, its ticks and its seconds. */
export async function settingsPart(t: TestContext, part: number) {
  gridTest(t)
  // A text setting may name a file: nothing is fetched.
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const rows: GridRow[] = []
  told(rows, declaredRow())
  const settings = partOf(part)
  const sweep: Sweep = { grid: (await sweepGrid(rows, OPENED_ID)).grid, fresh: true }
  try {
    if (part === 0) await secondWorldRow(rows, sweep.grid)
    for (const [at, setting] of settings.entries()) {
      if (await settingRows(rows, sweep.grid, setting)) sweep.fresh = false
      else if (!(await recovered(rows, sweep, setting, settings.length - at - 1))) break
    }
  } finally {
    await sweep.grid.engine.dispose()
  }
  assertGrid(`restGridSettings${part + 1}: settings, part ${part + 1} of ${SETTING_PARTS}`, rows)
}
