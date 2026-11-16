// A debug view whose program lands after the view came to rest is drawn again once, with it, and
// no more (`screenPassReady`, `followLanding`): the view's screen pass is swapped in, no frame held
// for it, and its landing tells the frame gate, as every program swapped in does. Over the lit quad
// under the sun, the shadow casters view shown (`paged-shadow-map-shadow-casters`): its text is
// drawn, its false colour's program held apart while the view comes to rest, then let land.
// Mutant: `screenPassReady` a pure read, which tells no gate — the view at rest keeps the image
// drawn without its false colour.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** The view the test shows: its false colour paints the image the lit quad draws. */
const VIEW = 'paged-shadow-map-shadow-casters'
/** The shadow casters' false colour (`casterColor.ts`): its program's label and its pass's. */
const COLOURS = 'Trillion3D shadow caster colours'
/** The pass the debug views' text is drawn with (the lines pass). */
const LINES = 'debug lines'
/** The one pose of the view at rest. */
const STILL = cameraAt(0.5, 5)

/** The debug views' code, loaded as its family loads it (`session/host/families.ts`). */
const loadCode = () => import('./debugViewsCode.ts')

/** `device`'s render programs compiled off the thread, the false colour's held apart until the
 *  returned function is called, the others made at once: installed before the session claims the
 *  device, as its handle takes the device's own `create*` then. */
function holdColours(device: GPUDevice) {
  const make = device.createRenderPipeline.bind(device)
  let release = () => {}
  const apart = new Promise<void>((done) => (release = done))
  device.createRenderPipelineAsync = async (descriptor) => {
    if (descriptor.label?.includes(COLOURS)) await apart
    return make(descriptor)
  }
  return release
}

/** The causes `session`'s frame gate is told of its resources from now on. */
function heard({ rt }: ReturnType<typeof litSession>) {
  const causes: number[] = []
  const { gate } = rt.run
  const told = gate.resourcesChanged.bind(gate)
  gate.resourcesChanged = (cause: number) => {
    causes.push(cause)
    told(cause)
  }
  return causes
}

/** Images of `session` asked from the still pose, never flushed — a read waits for the programs
 *  swapped in —, until three in a row draw none (the view at rest) or two hundred; whether it came. */
async function atRest(session: ReturnType<typeof litSession>) {
  let quiet = 0
  for (let image = 0; image < 200 && quiet < 3; image++) {
    const drawn = session.drawnImages()
    session.backend.render(STILL)
    await turn()
    quiet = session.drawnImages() === drawn ? quiet + 1 : 0
  }
  return quiet === 3
}

test('a debug view whose program lands at rest is drawn again once, with it, and no more', async () => {
  const served = servedFamily('debugViews', loadCode)
  served.open()
  // No temporal pass: a still image adds to no convergence that would draw on after it.
  const session = litSession({ temporalAntialiasing: false })
  const release = holdColours(session.gpu.device as unknown as GPUDevice)
  const colours = () => session.passes(`render ${COLOURS}`)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    session.backend.setDiagnostic(VIEW)
    // Moving images, never flushed, until the views' code arrived and the view's text is drawn.
    for (let image = 0; image < 200 && session.passes(LINES) === 0; image++) {
      session.backend.render(cameraAt(0.1 + image * 0.01, 5))
      await turn()
    }
    assert.ok(session.passes(LINES) > 0, "the view's text drawn")
    assert.equal(colours(), 0, 'its false colour compiling: drawn without it, no frame held')
    assert.ok(await atRest(session), 'the view at rest is held')
    assert.equal(colours(), 0, 'held without it')
    const causes = heard(session)
    const drawn = session.drawnImages()
    release()
    for (let waited = 0; waited < 20; waited++) await turn()
    assert.deepEqual(causes, [CAUSE.programLanded], 'its landing told once')
    for (let image = 0; image < 4; image++) {
      session.backend.render(STILL)
      await turn()
    }
    assert.equal(session.drawnImages(), drawn + 1, 'the view at rest drawn again once, no more')
    assert.equal(colours(), 1, 'that image drawn with its false colour')
  } finally {
    release()
    session.close()
    served.restore()
  }
})
