// THE REST GRID, R4 — R1 to R3 hold with more than one view: two views of two sizes drawn in turn,
// a page view parked (left undrawn by its frame cap), a page view on a canvas of its own, a page view
// looking where the main one does not. A world at rest stays still in every view; a change draws the
// views that show it and no other; a write of what is held, or a change of what a parked view alone
// would show, draws nothing. Then a page view's life at rest: added, resized, parked, its camera moved
// while parked, drawn again, removed. Opaque members under a sun, a member behind the main view.
import test from 'node:test'
import {
  MAIN_KEY,
  addSide,
  openGrid,
  removeSide,
  sideKey,
  type Grid,
  type GridSide,
} from './restGrid.fixture.ts'
import { assertGrid, type GridRow } from './restGridRows.fixture.ts'
import { changeRow, clockRow, noOpRow, openedRow } from './restGridCases.fixture.ts'
import { MEMBERS, SUN, backCamera, gridScene, memberOf } from './restGridScenes.fixture.ts'

/** The world every layout opens on: the floor, the caster, a member behind the main view. */
const opened = () =>
  openGrid(gridScene([MEMBERS.floor(), MEMBERS.caster(), MEMBERS.behind()]), { lights: [SUN] })

/** A camera write, as a page writes one. */
const nudged = (side: { camera: GridSide['camera'] }, x: number) => () => {
  side.camera.position.x += x
  side.camera.updateMatrixWorld()
}

/** The layouts beside the main view: the page view each adds, and the views that show the scene's
 *  caster (a view parked shows nothing, a view looking back does not show it). */
const LAYOUTS: Record<string, { side: Parameters<typeof addSide>[1]; seeCaster: string[] }> = {
  'two views of two sizes': { side: {}, seeCaster: [MAIN_KEY, sideKey(0)] },
  'a page view parked': { side: { drawn: false }, seeCaster: [MAIN_KEY] },
  'a page view on its own canvas': { side: { canvas: true }, seeCaster: [MAIN_KEY, sideKey(0)] },
  'a page view looking back': { side: { eye: backCamera() }, seeCaster: [MAIN_KEY] },
}

/** R1 to R3 in one layout: its opening, its clock running, a member moved and posed where it
 *  stands, the main camera moved, the page view's camera moved, the member behind moved. */
async function layoutRows(rows: GridRow[], name: string) {
  const { side: options, seeCaster } = LAYOUTS[name]
  const grid = await opened()
  try {
    const side = await addSide(grid, options)
    await openedRow(rows, grid, `${name}: opened, clock standing`)
    await clockRow(rows, grid, `${name}: clock running, nothing in view reads it`)
    const caster = memberOf(grid.scene, 'caster').position
    await changeRow(rows, grid, `${name}: the caster moved`, () => (caster.x += 0.1), seeCaster)
    await noOpRow(rows, grid, `${name}: the caster posed where it stands`, () =>
      caster.set(caster.x, caster.y, caster.z),
    )
    await changeRow(rows, grid, `${name}: the main camera moved`, nudged(grid, 0.1), [MAIN_KEY])
    const own = `${name}: the page view's camera moved`
    if (side.drawn) await changeRow(rows, grid, own, nudged(side, 0.1), [sideKey(0)])
    else await noOpRow(rows, grid, own, nudged(side, 0.1))
    const behind = memberOf(grid.scene, 'behind').position
    const seeBehind = options?.eye && side.drawn ? [sideKey(0)] : []
    const move = () => (behind.x += 0.1)
    // A scene change no view may show: a view drawn for it is listed with what it paid.
    await changeRow(rows, grid, `${name}: the member behind the main view moved`, move, seeBehind)
  } finally {
    await grid.engine.dispose()
  }
}

/** A page view's life in a world at rest, the main view drawing nothing for any of it. */
async function lifeRows(rows: GridRow[], grid: Grid) {
  const SIDE = [sideKey(0)]
  const made: { side?: GridSide } = {}
  const added = async () => void (made.side = await addSide(grid))
  await changeRow(rows, grid, 'a page view added', added, SIDE)
  const side = made.side
  if (!side) return
  // As the world measures a view over a rectangle of its canvas (`measurePlaced`): the rectangle's
  // size, then the rectangle, through the view's handle.
  const within = { x: 2, y: 2, width: 20, height: 10 }
  const resized = () => side.handle.resize(within.width, within.height, within)
  await changeRow(rows, grid, 'the page view resized', resized, SIDE)
  await noOpRow(rows, grid, 'the page view resized to its size', resized)
  const parked = side
  await noOpRow(rows, grid, 'the page view parked', () => (parked.drawn = false))
  await noOpRow(rows, grid, "the parked view's camera moved", nudged(parked, 0.2))
  // Its camera moved while it was parked: the image it shows is no longer its view's.
  await changeRow(rows, grid, 'the parked view drawn again', () => (parked.drawn = true), SIDE)
  await noOpRow(rows, grid, 'the page view removed', () => removeSide(grid, parked))
  const own = () => addSide(grid, { canvas: true })
  await changeRow(rows, grid, 'a page view on its own canvas added', own, SIDE)
}

test('the rest grid, R4: R1 to R3 hold with two views of two sizes, a parked view, a view on its own canvas and one looking elsewhere; a page view added, resized, parked and removed at rest', async (t) => {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  const rows: GridRow[] = []
  for (const name of Object.keys(LAYOUTS)) await layoutRows(rows, name)
  const grid = await opened()
  try {
    await openedRow(rows, grid, 'one view: opened, clock standing')
    await lifeRows(rows, grid)
  } finally {
    await grid.engine.dispose()
  }
  assertGrid('R4, views', rows)
})
