// THE REST GRID IN MOTION — a change that needs something made (a program, a target, a capture) may
// show its effect some ticks late, swapped in once made, but no view stops drawing for it: with every
// drawn view's camera moving at each tick, every tick has an image of every view drawn before the
// change, through it and after (`motionRow`). Each change is the session's call a page makes. A
// created material given to a member then moved to masked, a lamp added, a page
// view added, a reflection capture added, the sorted translucency switched off and on, the shadows'
// quality written (the lit programs made without their shadow code), on opaque members and a sorted
// pane under a sun, two views of two sizes. At a still view the same changes are the other families'
// rows, their delay listed.
import test from 'node:test'
import { addSide, openGrid, type Grid } from './restGrid.fixture.ts'
import { assertGrid, type GridRow } from './restGridRows.fixture.ts'
import { motionRow, primitiveOf } from './restGridCases.fixture.ts'
import { settingSetter } from './restGridSession.fixture.ts'
import { FRONT_LAMP, MEMBERS, SUN, gridScene } from './restGridScenes.fixture.ts'
import type { SceneMaterialPatch } from '../api/materialValues.ts'
import { SETTING_FAMILIES } from '../../../sdk-core/src/runtime/settingFamilies.ts'

/** `field` written `value` through the session's setter of the family that holds it. */
function setting(grid: Grid, field: string, value: unknown) {
  const family = Object.entries(SETTING_FAMILIES).find(([, { rules }]) => field in rules)
  if (!family) throw new Error(`no family holds ${field}`)
  const write = settingSetter(grid.session.rules, family[0], field)
  return () => write(value)
}

/** The changes made in motion, each made through the session's call a page makes: a material the
 *  page created given to the caster, then moved to masked; a lamp; a page view; a reflection
 *  capture; two settings. */
function changes(grid: Grid): [string, () => unknown][] {
  const { materials, lights, captures } = grid.session
  const paint = materials.createMaterial({ baseColor: [0.75, 0.25, 0.1] }).id
  const cut = { alphaMode: 'mask', alphaCutoff: 0.5, opacity: 0.4 } as SceneMaterialPatch
  return [
    [
      'the caster given a created material',
      () => materials.assignMaterial(primitiveOf(grid, 'caster'), paint),
    ],
    ["the caster's material moved, opaque to masked", () => materials.setMaterial(paint, cut)],
    ['a lamp added', () => lights.addLight(FRONT_LAMP)],
    ['a page view added', () => addSide(grid)],
    [
      'a reflection capture added',
      () => captures.addReflectionCapture({ id: 'hall', influenceRadius: 5 }),
    ],
    ['the sorted translucency switched off', setting(grid, 'oitSortedPixelsEnable', false)],
    ['the sorted translucency switched on', setting(grid, 'oitSortedPixelsEnable', true)],
    ["the shadows' quality written to 0", setting(grid, 'shadowQuality', 0)],
  ]
}

test('the rest grid in motion: a change that needs something made never leaves a tick without an image of a drawn view', async (t) => {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  const rows: GridRow[] = []
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster(), MEMBERS.pane()])
  const grid = await openGrid(scene, { lights: [SUN] })
  try {
    await addSide(grid)
    for (const [id, apply] of changes(grid)) await motionRow(rows, grid, `${id}, in motion`, apply)
  } finally {
    await grid.engine.dispose()
  }
  assertGrid('in motion', rows)
})
