// A cube capture added after the first image holds no frame
// (`createCubeCapturePipelines`): its programs are started, no capture is drawn while one
// compiles — the surfaces read the stand-in of none —, and the view is told once they all landed,
// its image drawn again and the capture due. Made while the session loads, they are asked: the
// first image waits for them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { CUBE_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { resolveCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { gatedDevice, holdApart } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { firstImageWaits } from '../../lighting/deferred/swapIn.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { surfaceRewritePipeline } from '../../lighting/deferred/surfaceOverride.ts'
import { createCubeCaptures } from './capture.ts'

const run = {
  revision: 1,
  captures: [resolveCubeCapture({ id: 'hall' })],
  settings: resolveSettings(CUBE_CAPTURE_RULES, {}),
}

/** Captures on `device`, what they told the view as their programs landed (its cause, as the module
 *  tells it), and their failures. */
function telling(device: GPUDevice) {
  const said = { told: [] as number[], failures: [] as unknown[] }
  const captures = createCubeCaptures(device, {
    failed: (error) => void said.failures.push(error),
    landed: () => void said.told.push(CAUSE.reflectionPrograms),
    captured: () => {},
    due: () => {},
  })
  return { captures, said }
}

/** Lands the programs of `captures` until the view is told: told once, and the capture due. */
async function landedOnce(
  { captures, said }: ReturnType<typeof telling>,
  land: () => Promise<unknown>,
  why: string,
) {
  for (let tries = 0; tries < 5 && said.told.length === 0; tries++) await land()
  assert.equal(said.told.length, 1, why)
  assert.equal(captures.due(run), true, 'due once they landed')
}

test('a capture added after the first image holds no frame: none drawn while its programs compile, the view told once they landed', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const told = telling(device)
  const { captures, said } = told
  assert.equal(pipelinesCompiling(device), false, 'started: no frame waits')
  assert.equal(captures.due(run), false, 'none drawn while they compile')
  await landedOnce(told, land, 'told once, all landed')
  assert.deepEqual(said.failures, [])
  captures.dispose((held) => held.destroy())
})

test('made while the session loads, a capture’s programs are asked: the first image waits for them', async () => {
  const { device, land } = gatedDevice()
  const { captures, said } = telling(device)
  await firstImageWaits(device, said.told, async () => {
    for (let tries = 0; tries < 5 && pipelinesCompiling(device); tries++) await land()
  })
  captures.dispose((held) => held.destroy())
})

// The rewrite of the surfaces a capture's views draw rough is one of its programs: no capture takes
// the slot to wait for its compile, nor holds a frame for it.
test('the surface rewrite a capture draws with is one of its programs: started with them, the capture not due before it landed, the view told once it did', async () => {
  const { device, land } = gatedDevice()
  const release = holdApart(device, 'Trillion3D surface rewrite')
  noteFirstImage(device)
  const told = telling(device)
  const { captures, said } = told
  assert.equal(surfaceRewritePipeline(device).pending, true, 'its compile started with theirs')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits')
  for (let tries = 0; tries < 5; tries++) await land()
  assert.equal(captures.due(run), false, 'its own landed, the rewrite not: not due')
  assert.equal(said.told.length, 0, 'nothing told before all landed')
  release()
  await landedOnce(told, land, 'told once, the rewrite landed')
  captures.dispose((held) => held.destroy())
})
