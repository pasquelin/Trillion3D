// The hair strands are a module, on by default, a switch over the `hairStrands` setting: a world
// that says nothing draws its strands as it always did, and the setting — as a saved scene, the
// page or the editor write it — still turns them off while the module runs.
// Off, no strand is drawn and nothing stands in their place: the row wants no image, so their code
// is never asked, their file is not read, and the stop gives back what the session holds of them
// through the retire list, destroyed at once outside a frame, and lets go of their file, which the
// start reads again — a read the stop found under way tells no failure. A session opened while the
// module is off is told so, and draws none. The strands follow no deformation: the deformation
// module off, they are drawn as the compiler laid them in the scene's space, the head they grow on
// drawn at rest.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { HAIR_MODULE } from '../../../../sdk-core/src/modules/hair/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { hairStrandsFixture, parseHairStrands } from '../../../../sdk-core/src/hair/kit.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  draw,
  drawnAskingNone,
  drawnUntil,
  servedFamily,
  turn,
} from '../../frame/slots/passSlot.fixture.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { HAIR_SLOT } from './engine.ts'
import { createHairGate } from './world/engine.ts'
import { loadHairCode } from './kit.fixture.ts'
import { groomSession } from './hairSession.fixture.ts'
import { openedAfterStop, slotWorld, wordTurnsGate } from '../../session/world/slotWorld.fixture.ts'
import { madeAlive } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { declared } from '../../../../sdk-core/src/modules/descriptor.fixture.ts'

/** One group of one strand of three points along y, about the lit quad's middle. */
const STRANDS = parseHairStrands(
  hairStrandsFixture([{ id: 0, curves: [[0, 0, 0, 0, 0.1, 0, 0, 0.2, 0]] }]),
)

/** What a device of a desktop adapter grants a stage beyond WebGPU's defaults, which the strands'
 *  programs bind past: the light of their samples reads 13 storage buffers in its fragment stage,
 *  the lit passes' and their own. The engine asks the adapter's own (`requestExplorerDevice`). */
const ROOM = { maxStorageBuffersPerShaderStage: 16 }

type Groom = ReturnType<typeof groomSession>

/** Whether a buffer or texture the device made is one the strands' code holds for the session, by
 *  its label (`Trillion3D hair strands …`, the curve raster's `hair strands raster`): the scene's
 *  groups, every view's targets, samples, nodes, sets and passes' blocks; not what stays made once
 *  on the device — the coverage table and the stand-in of the draws, made once as the programs
 *  are —, nor the debug lines pass every instrument draws its text with. */
const heldLabel = (label: string | undefined) =>
  !!label &&
  label.includes('hair strands') &&
  !/coverage table|no sampled draws|debug lines/.test(label)

/** The strands' buffers and textures `groom`'s device made and has not destroyed. */
const alive = ({ session: { gpu } }: Groom) => madeAlive(gpu, heldLabel).length

/** The commands of the strands' passes `groom` recorded. */
const strandPasses = ({ session }: Groom) => session.passes('Trillion3D hair strands')

/** Images drawn a turn apart, so the programs the strands ask land, until one more of the strands'
 *  passes is recorded than `before`, or fifty. */
async function drawStrands(groom: Groom, before = strandPasses(groom)) {
  await drawnUntil(groom.session, () => strandPasses(groom) > before, 50, turn)
}

/** A groom of `strands` (`STRANDS`, or the read that gives them), `on` as its setting says, opened
 *  under a world's gate on the strands (`slotWorld`), the family served by the test behind its
 *  gate. */
const hairWorld = (
  t: TestContext,
  on = true,
  context: Partial<EngineContext> = {},
  strands: Parameters<typeof groomSession>[2] = STRANDS,
) =>
  slotWorld(t, 'hair', servedFamily('hair', loadHairCode), (gate) =>
    groomSession(on, { ...context, hairGate: gate }, strands, ROOM),
  )

type HairWorld = ReturnType<typeof hairWorld>

/** The session `world` opens now, its family served and its preparation ended. */
async function preparedGroom(world: HairWorld) {
  const groom = world.open()
  world.served.open()
  await groom.session.backend.prepare()
  return groom
}

/** `groom`, opened by `world` and drawn three images once its family is served and its
 *  preparation ended, asks no code of the strands, reads no file of them and draws none. */
async function drawsNoStrand(world: HairWorld, groom: Groom) {
  await drawnAskingNone(world.served, groom.session)
  assert.equal(groom.reads(), 0, 'their file never read')
  assert.deepEqual([strandPasses(groom), alive(groom)], [0, 0])
}

/** A runtime as the row reads it: a cache that carries strands, the strands on, under `gate`. */
const rowRuntime = (gate: { drawn: boolean }) =>
  ({
    context: { hairGate: gate, hairStrandsFile: () => Promise.resolve(STRANDS), hairStrands: true },
  }) as unknown as WebgpuPagesRuntime

test('the hair module is on by default, with no part; the strands settings are its own', () => {
  assert.deepEqual(declared(HAIR_MODULE), ['hair', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.hairStrands, 'hair')
})

test("the module's word turns its world's gate and tells the world; a session opened while off is told too", (t) =>
  wordTurnsGate(t, 'hair'))

test('off, the row wants no image whatever the setting says', () => {
  const gate = createHairGate()
  const rt = rowRuntime(gate)
  assert.equal(HAIR_SLOT.wanted(rt), true)
  gate.drawn = false
  assert.equal(HAIR_SLOT.wanted(rt), false)
})

test('on: the strands drawn; off: all the session held given back, none drawn nor read; on again: drawn', async (t) => {
  const world = hairWorld(t)
  const groom = await preparedGroom(world)
  await drawStrands(groom)
  // Read anew at each look: the stop takes the scene's state away and the start makes it again.
  const scene = () => groom.session.rt.hair?.scene
  assert.ok(scene(), "the strands' scene made from their file")
  assert.equal(groom.reads(), 1, 'their file read once')
  assert.ok(strandPasses(groom) > 0, 'the strands drawn')
  assert.ok(alive(groom) > 0, 'their groups and views held')
  world.modules.page.set('hair', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the stop itself outside any frame (`releasePassSlot`).
  assert.equal(alive(groom), 0, 'all given back')
  assert.equal(groom.session.rt.hair, undefined, "the scene's state given back")
  const drawn = strandPasses(groom)
  await draw(groom.session.backend, 2)
  assert.equal(strandPasses(groom), drawn, 'off: nothing drawn')
  assert.equal(alive(groom), 0, 'off: nothing made again')
  assert.equal(groom.reads(), 1, 'off: their file not read again')
  world.modules.page.set('hair', true)
  await drawStrands(groom, drawn)
  assert.ok(scene(), 'back on: their scene made again')
  assert.equal(groom.reads(), 2, 'back on: their file, let go at the stop, read again')
  assert.ok(strandPasses(groom) > drawn, 'back on: drawn again')
  assert.ok(alive(groom) > 0, 'back on: held again')
})

test('a stop while their file is read tells no failure of the read it let go, and the start reads it again', async (t) => {
  let abandon: (reason: unknown) => void = () => {}
  // A read that lands only when let go, as the session's reader's download aborted by its stop.
  const pending = () => new Promise<never>((_, reject) => (abandon = reject))
  const world = hairWorld(t, true, {}, pending)
  const groom = await preparedGroom(world)
  for (let image = 0; image < 50 && !groom.reads(); image++) await draw(groom.session.backend, 1)
  assert.equal(groom.reads(), 1, 'their file asked')
  const failed = t.mock.method(groom.session.rt.diag, 'diagnosticFailure', () => {})
  world.modules.page.set('hair', false)
  abandon(new Error('the read was let go'))
  await turn()
  assert.equal(failed.mock.callCount(), 0, 'no failure told')
  world.modules.page.set('hair', true)
  await draw(groom.session.backend, 2)
  assert.equal(groom.reads(), 2, 'the start reads it again')
})

test('a session opened after the stop is told so, asks no code, reads no file and draws no strand', async (t) => {
  const world = hairWorld(t)
  const groom = openedAfterStop(world, 'hair')
  await drawsNoStrand(world, groom)
})

test('the module on, the strands switched off by their setting — as a saved scene or the page writes it: none asked, read nor drawn, as before the module', async (t) => {
  const world = hairWorld(t, false)
  const groom = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  await drawsNoStrand(world, groom)
})

test('the deformation off, the strands are drawn all the same: they read nothing of its word', async (t) => {
  const world = hairWorld(t, true, { deformationGate: { drawn: false } })
  const groom = await preparedGroom(world)
  await drawStrands(groom)
  // Bound to no skeleton, the compiler laying them in the scene's space: nothing ties them to the
  // deformation's word, which hides none of them.
  assert.ok(groom.session.rt.hair?.scene, 'their scene made')
  assert.ok(strandPasses(groom) > 0, 'drawn')
})
