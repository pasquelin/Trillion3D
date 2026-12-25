// A cube capture added after the first image holds no frame
// (`createCubeCapturePipelines`): its programs are started, no capture is drawn while one
// compiles — the surfaces read the stand-in of none —, and the view is told once they all landed,
// its image drawn again and the capture due. Made while the session loads, they are asked: the
// first image waits for them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { gatedDevice, holdApart } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { firstImageWaits, landCompiled, landUntil } from '../../lighting/deferred/swapIn.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { surfaceRewritePipeline } from '../../lighting/deferred/surfaceOverride.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { createCubeCaptures } from './capture.ts'
import { oneHall as run } from './captureRedo.fixture.ts'

/** Captures on `device`, what they told the view as their programs landed (written as the cause
 *  their frame passes the gate with that word, `encodeCubeCapture.ts`; the captures name none), and
 *  their failures. */
function telling(device: GPUDevice) {
  const said = { told: [] as number[], failures: [] as unknown[], rests: 0 }
  const captures = createCubeCaptures(device, {
    failed: (error) => void said.failures.push(error),
    landed: () => void said.told.push(CAUSE.reflectionPrograms),
    captured: () => {},
    due: () => {},
    rested: () => void said.rests++,
  })
  return { captures, said }
}

/** Lands the programs of `captures` until the view is told: told once, and the capture due. */
async function landedOnce(
  { captures, said }: ReturnType<typeof telling>,
  land: () => Promise<unknown>,
  why: string,
) {
  await landUntil(land, () => said.told.length !== 0)
  assert.equal(said.told.length, 1, why)
  assert.equal(captures.due(run), true, 'due once they landed')
}

test('a capture added after the first image holds no frame: none drawn while its programs compile, the view told once they landed', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const made = telling(device)
  const { captures, said } = made
  assert.equal(pipelinesCompiling(device), false, 'started: no frame waits')
  assert.equal(captures.due(run), false, 'none drawn while they compile')
  await landedOnce(made, land, 'told once, all landed')
  assert.deepEqual(said.failures, [])
  captures.dispose((held) => held.destroy())
})

test('made while the session loads, a capture’s programs are asked: the first image waits for them', async () => {
  const { device, land } = gatedDevice()
  const { captures, said } = telling(device)
  await firstImageWaits(device, said.told, () => landCompiled(land, device))
  captures.dispose((held) => held.destroy())
})

// The rewrite of the surfaces a capture's views draw rough is one of its programs: no capture takes
// the slot to wait for its compile, nor holds a frame for it.
test('the surface rewrite a capture draws with is one of its programs: started with them, the capture not due before it landed, the view told once it did', async () => {
  const { device, land } = gatedDevice()
  const release = holdApart(device, 'Trillion3D surface rewrite')
  noteFirstImage(device)
  const made = telling(device)
  const { captures, said } = made
  assert.equal(surfaceRewritePipeline(device).pending, true, 'its compile started with theirs')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits')
  for (let tries = 0; tries < 5; tries++) await land()
  assert.equal(captures.due(run), false, 'its own landed, the rewrite not: not due')
  assert.equal(said.told.length, 0, 'nothing told before all landed')
  release()
  await landedOnce(made, land, 'told once, the rewrite landed')
  captures.dispose((held) => held.destroy())
})

// A group wholly refused wakes no view (`followCompile`): whoever waits for the captures of a still one is told by the refusal itself.
test('programs refused for good after the last image: whoever waits is told, no image drawn', async () => {
  const { device } = gatedDevice()
  const refused = () => Promise.reject(new Error('refused'))
  Object.assign(device, { createRenderPipelineAsync: refused, createComputePipelineAsync: refused })
  noteFirstImage(device)
  const { captures, said } = telling(device)
  assert.equal(captures.due(run), false, 'the last image: their programs compile')
  await turns(4)
  assert.ok(said.failures.length > 0)
  assert.deepEqual(said.told, [], 'the view left at rest')
  assert.ok(said.rests > 0, 'told')
  assert.equal(captures.whole, true, 'none will be made')
  captures.dispose((held) => held.destroy())
})
