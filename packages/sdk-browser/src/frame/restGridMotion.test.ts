// THE REST GRID IN MOTION — a change that needs something made (a program, a target, a capture) may
// show its effect some ticks late, swapped in once made, but no view stops drawing for it: with every
// drawn view's camera moving at each tick, every tick has an image of every view drawn before the
// change, through it and after (`motionRow`). A member's class moved to masked, a lamp added, a page
// view added, a reflection capture added, the sorted translucency switched off and on, the shadows'
// quality written (the lit programs made without their shadow code), on opaque members and a sorted
// pane under a sun, two views of two sizes. At a still view the same changes are the other families'
// rows, their delay listed.
import test from 'node:test'
import { addSide, openGrid, type Grid } from './restGrid.fixture.ts'
import { assertGrid, type GridRow } from './restGridRows.fixture.ts'
import { motionRow } from './restGridCases.fixture.ts'
import { FRONT_LAMP, MEMBERS, SUN, gridScene, surfaceOf } from './restGridScenes.fixture.ts'
import { write, type SceneMaterialPatch } from '../api/materialValues.ts'
import type { AlphaChange } from '../placement/engineSceneUpdates.ts'
import { SETTING_FAMILIES } from '../../../sdk-core/src/runtime/settingFamilies.ts'
import { settingWriter } from '../../../sdk-core/src/contracts/settingRules.ts'

/** `field` written `value` through the writer of the family that holds it, as a session's setter. */
function setting(grid: Grid, field: string, value: unknown) {
  const family = Object.values(SETTING_FAMILIES).find(({ rules }) => field in rules)
  if (!family) throw new Error(`no family holds ${field}`)
  return () => settingWriter(family.rules, grid.context as never)(field as never, value as never)
}

/** The changes made in motion, each applied as the session writes it. */
function changes(grid: Grid): [string, () => unknown][] {
  const surface = surfaceOf(grid.scene, 'caster')
  const masked: AlphaChange = { surfaces: [surface], from: 'opaque', to: 'mask' }
  const cut = { alphaMode: 'mask', alphaCutoff: 0.5, opacity: 0.4 } as SceneMaterialPatch
  const store = grid.context.sceneReflectionCapture!
  return [
    [
      "a member's class moved, opaque to masked",
      () => {
        write(surface, cut, masked.to)
        grid.engine.refreshMaterials(true, masked)
      },
    ],
    [
      'a lamp added',
      () => {
        grid.lights.add(FRONT_LAMP)
        grid.engine.refreshSceneLights()
      },
    ],
    ['a page view added', () => addSide(grid)],
    [
      'a reflection capture added',
      () => {
        store.add({ id: 'hall', influenceRadius: 5 })
        grid.engine.refreshFogVolumes()
      },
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
