// The atmosphere's programs are swapped in after the session's first image (`askAtmosphere`): an
// atmosphere added draws no air until they landed, and a shape the quality settings made anew is
// compiled aside while the work in place draws the air as it was; no frame is held on them, a page's
// read waits for them, and their landing draws the view with them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { validateSceneAtmosphere } from '../../../../sdk-core/src/scene/core/atmosphere.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { cameraAt } from '../backend/twoPlaces.fixture.ts'
import { draw, litSession, turn } from '../slots/passSlot.fixture.ts'
import { programsHeld } from '../../modules/sky/skyLanding.fixture.ts'
import { airRequests, airStateOf } from './airState.ts'
import { askAtmosphere } from './encodeAtmosphere.ts'
import { untag } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'

/** The labels of the atmosphere's programs: its compute passes, the sky's draw, the haze on the
 *  opaque surfaces. */
const AIR = /^Trillion3D (air |sky$|opaque haze$)/

type Session = ReturnType<typeof litSession>

/** The images whose air was built: one compute pass of the air an image. */
const airBuilt = ({ gpu }: Session) =>
  gpu.commands.filter((command) => command === 'compute Trillion3D air').length

/** `count` images rendered, not flushed — a flush waits for what is swapped in —, each drawn, none
 *  held on the atmosphere's programs; how many of them built the air. */
async function drawnWithout(session: Session, count: number) {
  const air = airBuilt(session)
  for (let image = 0; image < count; image++) {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(0.1 + image * 0.01, 5))
    await turn()
    assert.equal(session.drawnImages(), drawn + 1, 'drawn, never held on the air')
    assert.equal(
      session.waitedFor().some((label) => AIR.test(label)),
      false,
      'no frame waits for its programs',
    )
  }
  return airBuilt(session) - air
}

test("an atmosphere added after the session's first image holds no frame while its programs compile: the images drawn without air, then with it once they landed", async () => {
  const session = litSession()
  const { rt, backend } = session
  const { hold, land } = programsHeld(session, AIR)
  try {
    await backend.prepare()
    await draw(backend, 2)
    hold()
    rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
    assert.equal(await drawnWithout(session, 3), 0, 'no air while its programs compile')
    assert.equal(rt.gpu.atmosphere?.ready, false)
    land()
    await draw(backend, 2)
    assert.equal(rt.gpu.atmosphere?.ready, true, 'landed')
    assert.equal(await drawnWithout(session, 1), 1, 'drawn with its air')
  } finally {
    land()
    await session.close()
  }
})

test('a shape of the air the quality settings make after the first image is compiled aside, the air drawn as it was meanwhile, and replaces it once it landed', async () => {
  const session = litSession()
  const { rt, backend } = session
  const { hold, land } = programsHeld(session, AIR)
  try {
    rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
    await backend.prepare()
    await draw(backend, 2)
    const drawn = rt.gpu.atmosphere!,
      before = airStateOf(rt).key
    hold()
    const context = rt.context as { skyTableFast?: boolean }
    context.skyTableFast = !airStateOf(rt).shape.skyView.fast
    settingsWritten(rt.context)
    assert.equal(await drawnWithout(session, 3), 3, 'the air drawn by every image meanwhile')
    assert.equal(rt.gpu.atmosphere, drawn, 'by the work in place')
    assert.equal(airStateOf(rt).key, before, 'under the shape drawn')
    land()
    await draw(backend, 2)
    assert.notEqual(rt.gpu.atmosphere, drawn, 'replaced once it landed')
    assert.notEqual(airStateOf(rt).key, before, 'its shape taken')
    assert.equal(rt.gpu.atmosphereAside, undefined)
  } finally {
    land()
    await session.close()
  }
})

/** `session`'s compute compiles labelled `label` held from `hold` until `land`, the others landing
 *  as they come. Given before its preparation makes its handle of the device. */
function computeHeld({ gpu: { device } }: Session, label: string) {
  let holding = false,
    land = () => {}
  const landed = new Promise<void>((resolve) => (land = resolve))
  device.createComputePipelineAsync = async (descriptor) => {
    if (holding && untag(descriptor.label) === label) await landed
    return device.createComputePipeline(descriptor)
  }
  return { hold: () => void (holding = true), land }
}

/** `count` images rendered, not flushed — a flush waits for what is swapped in —, a turn after each. */
async function rendered({ backend }: Session, count: number) {
  for (let image = 0; image < count; image++) {
    backend.render(cameraAt(0.1 + image * 0.01, 5))
    await turn()
  }
}

// The work made aside over a new shape replaces the work in place once the variants the image asks
// of it landed too (`airSwapped`): where it was swapped in on its own programs alone, the images
// until its haze apart landed drew the plain haze where the work in place gave them the haze apart.
test('work made aside over a new shape replaces the air only once the variants the image asks landed too', async () => {
  const session = litSession()
  const { rt, backend } = session
  const { hold, land } = computeHeld(session, 'Trillion3D air haze apart')
  try {
    rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
    // What the clouds that fade the haze in apart ask of the air.
    airRequests(rt).separate = true
    await backend.prepare()
    await draw(backend, 2)
    const drawn = rt.gpu.atmosphere!
    assert.equal(drawn.variant('hazeSeparate').ready, true, 'the haze apart drawn')
    hold()
    const context = rt.context as { skyTableFast?: boolean }
    context.skyTableFast = !airStateOf(rt).shape.skyView.fast
    settingsWritten(rt.context)
    await rendered(session, 4)
    assert.equal(rt.gpu.atmosphereAside?.ready, true, 'the work aside’s own programs landed')
    assert.equal(
      rt.gpu.atmosphere,
      drawn,
      'the work in place draws on while its haze apart compiles',
    )
    land()
    await draw(backend, 2)
    assert.notEqual(rt.gpu.atmosphere, drawn, 'replaced once it landed')
    assert.equal(rt.gpu.atmosphere?.variant('hazeSeparate').ready, true, 'its haze apart with it')
    assert.equal(rt.gpu.atmosphereAside, undefined)
  } finally {
    land()
    await session.close()
  }
})

// A shape the settings make while a view that shows no air is drawn — a raw view — waits for a view
// that shows it (`askAtmosphere`): back in the lit view, the work over it is made aside while the
// work in place draws the air. Where the raw view let go of the work in place, the lit view drew no
// sky nor haze until the new programs landed.
test('a shape made while a raw view is shown waits for the lit view, made aside there while the air is drawn as it was', async () => {
  const session = litSession()
  const { rt, backend } = session
  const { hold, land } = programsHeld(session, AIR)
  try {
    rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
    await backend.prepare()
    await draw(backend, 2)
    const drawn = rt.gpu.atmosphere!,
      before = airStateOf(rt).key
    backend.setDiagnostic('clusters')
    await draw(backend, 1)
    hold()
    const context = rt.context as { skyTableFast?: boolean }
    context.skyTableFast = !airStateOf(rt).shape.skyView.fast
    settingsWritten(rt.context)
    await rendered(session, 2)
    assert.equal(rt.gpu.atmosphere, drawn, 'the work in place kept while no air is shown')
    assert.equal(airStateOf(rt).key, before, 'the new shape waiting')
    backend.setDiagnostic('beauty')
    assert.equal(await drawnWithout(session, 3), 3, 'the air drawn by every image of the lit view')
    assert.equal(rt.gpu.atmosphere, drawn, 'by the work in place')
    land()
    await draw(backend, 2)
    assert.notEqual(rt.gpu.atmosphere, drawn, 'replaced once the work aside landed')
    assert.notEqual(airStateOf(rt).key, before, 'its shape taken')
    assert.equal(rt.gpu.atmosphereAside, undefined)
  } finally {
    land()
    await session.close()
  }
})

// The work the air's work made aside replaces is retired with the image that may still bind it
// (`retire`), as the raster replaced is: this image's clouds read its frame before the air is
// encoded. Disposed at once, the encoder of that image named a destroyed buffer.
test('the air work replaced is retired with the image that may bind it, not disposed at once', async () => {
  const session = litSession()
  const { rt, backend } = session
  const { hold, land } = programsHeld(session, AIR)
  try {
    rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
    await backend.prepare()
    await draw(backend, 2)
    const drawn = rt.gpu.atmosphere!,
      dispose = drawn.dispose
    let disposed = false
    drawn.dispose = () => {
      disposed = true
      dispose()
    }
    hold()
    const context = rt.context as { skyTableFast?: boolean }
    context.skyTableFast = !airStateOf(rt).shape.skyView.fast
    settingsWritten(rt.context)
    await rendered(session, 2)
    land()
    await turn()
    assert.equal(rt.gpu.atmosphere, drawn, 'in place until an ask finds the work aside landed')
    // The ask of the frame entry, or of the air's encoding with the clouds' maps already encoded.
    askAtmosphere(rt, rt.gpu.device!)
    assert.notEqual(rt.gpu.atmosphere, drawn, 'replaced')
    assert.equal(disposed, false, 'retired, not disposed at once')
    await draw(backend, 2)
    assert.equal(disposed, true, 'and let go once no image may bind it')
  } finally {
    land()
    await session.close()
  }
})
