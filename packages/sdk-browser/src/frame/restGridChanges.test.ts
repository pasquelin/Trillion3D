// THE REST GRID, R2 and R3 on one view — each change applied to a world at rest, as its page or its
// world writes it: what changes the image draws it at the next tick and rests again within K images
// (R2); a write of the value held, or what no view shows, draws nothing (R3). Opaque members under a
// sun: the camera moved then still; a member moved, posed where it stands, hidden, shown; a material
// created, given, written — colour, roughness, class (opaque to masked) —; the sun's colour, turn and
// shadow; a lamp added, moved, removed; the
// world's clock run, paused, resumed; the canvas resized; a capture drawn aside, the shown image
// read; a cube capture added, asked again, rewritten as it is, removed; a second world opened
// on the device. Rows the fake device cannot play are listed with their reason.
import test from 'node:test'
import { MAIN_KEY, drawBeside, onGrid, openGrid, type Grid } from './restGrid.fixture.ts'
import { assertGrid, leftOut, type GridRow } from './restGridRows.fixture.ts'
import { gridTest } from './restGridRun.fixture.ts'
import { changeRow, noOpRow, primitiveOf } from './restGridCases.fixture.ts'
import { FRONT_LAMP, MEMBERS, SUN, gridScene, memberOf } from './restGridScenes.fixture.ts'
import type { SceneMaterialPatch } from '../api/materialValues.ts'
import type { SceneLight } from '../../../sdk-core/src/scene/light/contracts.ts'

const MAIN = [MAIN_KEY]

/** The camera and a member, as a page writes them. */
async function poseRows(rows: GridRow[], grid: Grid) {
  const moved = (x: number) => () => {
    grid.camera.position.x += x
    grid.camera.updateMatrixWorld()
  }
  await changeRow(rows, grid, 'the main camera moved one tick, then still', moved(0.1), MAIN)
  await noOpRow(rows, grid, 'the main camera written where it stands', moved(0))
  const lens = () => {
    const fov = grid.camera.fov
    grid.camera.fov = fov
    grid.camera.updateProjectionMatrix()
  }
  await noOpRow(rows, grid, "the main camera's lens written as it is", lens)
  const caster = memberOf(grid.scene, 'caster'),
    at = caster.position
  await changeRow(rows, grid, 'a member moved', () => (at.x += 0.1), MAIN)
  await noOpRow(rows, grid, 'a member posed where it stands', () => at.set(at.x, at.y, at.z))
  // The session's move by name (`setTransform`), as a page or an editor repeats it.
  const pose = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.2, 0, 0.5, 1)
  const placed = () => grid.session.lights.setTransform('caster', pose)
  await changeRow(rows, grid, 'a member placed (`setTransform`)', placed, MAIN)
  await noOpRow(rows, grid, 'a member placed where it stands (`setTransform`)', placed)
  await changeRow(rows, grid, 'a member hidden', () => (caster.visible = false), MAIN)
  await noOpRow(rows, grid, 'a hidden member hidden again', () => (caster.visible = false))
  // At the engine's seam an object a page adds to a held batch is a row shown again.
  const shown = () => (caster.visible = true)
  await changeRow(rows, grid, 'a hidden member shown (an object added)', shown, MAIN)
  await noOpRow(rows, grid, 'a shown member shown again', shown)
}

/** A material as a page makes and writes it: created (worn by nothing, so in no image), given to
 *  the caster (`assignMaterial`), then written (`setMaterial`). */
async function materialRows(rows: GridRow[], grid: Grid) {
  const { materials } = grid.session
  let paint = ''
  const created = () => (paint = materials.createMaterial({ baseColor: [0.75, 0.25, 0.1] }).id)
  await noOpRow(rows, grid, 'a material created, worn by nothing', created)
  const worn = () => materials.assignMaterial(primitiveOf(grid, 'caster'), paint)
  await changeRow(rows, grid, 'the caster given the created material', worn, MAIN)
  await noOpRow(rows, grid, 'the caster given the material it wears', worn)
  const written = (patch: SceneMaterialPatch) => () => materials.setMaterial(paint, patch)
  const blue = { baseColor: [0, 0.5, 1] } as SceneMaterialPatch
  await changeRow(rows, grid, "a member's colour written", written(blue), MAIN)
  await noOpRow(rows, grid, "a member's colour written as it is", written(blue))
  const rough = { roughness: 0.3 } as SceneMaterialPatch
  await changeRow(rows, grid, "a member's roughness written", written(rough), MAIN)
  await noOpRow(rows, grid, "a member's roughness written as it is", written(rough))
  // Its opacity under the cutoff: the member masked away, a change of the image.
  const cut = { alphaMode: 'mask', alphaCutoff: 0.5, opacity: 0.4 } as SceneMaterialPatch
  await changeRow(rows, grid, "a member's class moved, opaque to masked", written(cut), MAIN)
}

/** The scene's lights, as the session writes them (`setLight`, `addLight`, `removeLight`). */
async function lightRows(rows: GridRow[], grid: Grid) {
  const { lights } = grid.session
  const lit = (id: string, patch: Partial<Omit<SceneLight, 'id'>>) => () =>
    lights.setLight(id, patch)
  const warm = { color: [1, 0.8, 0.6] } as Partial<SceneLight>
  await changeRow(rows, grid, "the sun's colour written", lit('sun', warm), MAIN)
  await noOpRow(rows, grid, "the sun's colour written as it is (`setLight`)", lit('sun', warm))
  const turned = { direction: [0.3, -0.5, -1] } as Partial<SceneLight>
  await changeRow(rows, grid, 'the sun turned', lit('sun', turned), MAIN)
  await changeRow(rows, grid, "the sun's shadow off", lit('sun', { castsShadow: false }), MAIN)
  await changeRow(rows, grid, "the sun's shadow on again", lit('sun', { castsShadow: true }), MAIN)
  await changeRow(rows, grid, 'a lamp added', () => lights.addLight(FRONT_LAMP), MAIN)
  const held = FRONT_LAMP as Partial<SceneLight> & { range?: number }
  const strength = { intensity: held.intensity } as Partial<SceneLight>
  await noOpRow(rows, grid, "the lamp's intensity written as it is", lit(FRONT_LAMP.id, strength))
  const reach = { range: held.range } as Partial<SceneLight>
  await noOpRow(rows, grid, "the lamp's range written as it is", lit(FRONT_LAMP.id, reach))
  const moved = { position: [0.2, 0, 1.5] } as Partial<SceneLight>
  await changeRow(rows, grid, 'the lamp moved', lit(FRONT_LAMP.id, moved), MAIN)
  const removed = () => lights.removeLight(FRONT_LAMP.id)
  await changeRow(rows, grid, 'the lamp removed', removed, MAIN)
}

/** The world's clock, nothing in view reading it, and the canvas, as the session sizes it
 *  (`resize`: the drawing size and the camera's shape). */
async function clockAndCanvasRows(rows: GridRow[], grid: Grid) {
  const runs = (on: boolean) => () => (grid.clock.runs = on)
  await noOpRow(rows, grid, "the world's clock set running", runs(true))
  // The engine reads a paused world and one at a time scale of 0 alike: its time stands.
  await noOpRow(rows, grid, "the world's clock paused (or its time scale 0)", runs(false))
  await noOpRow(rows, grid, "the world's clock resumed", runs(true))
  grid.clock.runs = false
  const sized = (width: number, height: number) => () => grid.session.viewport.resize(width, height)
  await changeRow(rows, grid, 'the canvas resized', sized(48, 24), MAIN)
  await noOpRow(rows, grid, 'the canvas resized to the size it has', sized(48, 24))
  await changeRow(rows, grid, 'the canvas resized back', sized(32, 32), MAIN)
}

/** Captures as a page asks them: one drawn aside (`captureView`, its own view `aside:-1`), the
 *  shown image read (`capture`), the cube captures (`addCubeCapture`, …). */
async function captureRows(rows: GridRow[], grid: Grid) {
  const { reads, captures } = grid.session
  const aside = () => reads.captureView(16, 16)
  await changeRow(rows, grid, 'a capture drawn aside', aside, ['aside:-1'])
  await noOpRow(rows, grid, 'the shown image read', () => reads.capture(), { rule: 'R3 (a read)' })
  const hall = { id: 'hall', influenceRadius: 5 }
  const added = () => captures.addCubeCapture(hall)
  await changeRow(rows, grid, 'a cube capture added', added, MAIN)
  // A page's ask to capture again: the captures drawn again, and the view that shows their light
  // drawn with them. The ask's promise is kept by those images: the row draws them before it is awaited.
  let shown: Promise<void> | undefined
  const again = () => void (shown = captures.recaptureCubeCaptures())
  await changeRow(rows, grid, 'the cube captures asked again', again, ['aside:-1', ...MAIN])
  await shown
  const same = () => captures.setCubeCaptureObject('hall', { influenceRadius: 5 })
  await noOpRow(rows, grid, 'a cube capture written as it is', same)
  const removed = () => captures.removeCubeCapture('hall')
  await changeRow(rows, grid, 'a cube capture removed', removed, MAIN)
}

/** A second world opened on the device, drawn in the same ticks: nothing of the first's image. */
async function secondWorldRows(rows: GridRow[], grid: Grid) {
  let second: Grid | undefined
  const opened = async () => {
    const scene = gridScene([MEMBERS.floor(), MEMBERS.caster()])
    second = await openGrid(scene, { lights: [SUN], device: grid.device })
    drawBeside(grid, second)
  }
  try {
    await noOpRow(rows, grid, 'a second world opened on the device', opened)
  } finally {
    grid.beside.length = 0
    await second?.engine.dispose()
  }
}

/** The rows the fake device cannot play, and why. */
const LEFT_OUT = [
  leftOut(
    'a member evicted by streaming',
    'R2',
    'the scenes are one exact cluster a member, every page resident: no pool pressure evicts one',
  ),
  leftOut(
    'a page landing at rest',
    'R2',
    'every page is resident at the opening; a landing that changes a still image needs a coarser ancestor drawn first (deep DAG fixtures), not built under lights',
  ),
  leftOut(
    "a member's class moved, opaque to blended",
    'R2',
    "a move between the opaque rows and the blend items is the placements' (placement/append/classMove*.ts); the grid's members are not placed by rows",
  ),
  leftOut("a member's texture written as it is", 'R3', "the grid's surfaces wear no texture"),
  leftOut(
    'a sky module part written as it is (`world.modules.set`)',
    'R3',
    'the module manager above the session keys each part and applies a change alone (sdk-core modules/manager.ts, its unit manager.test.ts); the grid drives the session',
  ),
]

test('the rest grid, R2 and R3 on one view: each change at rest draws at the next tick and rests within K; a write of what is held draws nothing', async (t) => {
  gridTest(t)
  const rows: GridRow[] = [...LEFT_OUT]
  await onGrid(gridScene([MEMBERS.floor(), MEMBERS.caster()]), { lights: [SUN] }, async (grid) => {
    for (const family of [poseRows, materialRows, lightRows, clockAndCanvasRows, captureRows])
      await family(rows, grid)
    await secondWorldRows(rows, grid)
  })
  assertGrid('restGridChanges: R2 and R3, one view', rows)
})
