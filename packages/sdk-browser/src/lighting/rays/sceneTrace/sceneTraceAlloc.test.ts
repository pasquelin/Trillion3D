// The scene trace an image asks at every image (`ensureSceneTrace`), found held, is answered by the record held for it, the
// shape asked written in place (`askedShape`) and compared with the trace's key part by part: where each image made the
// shape, its two parts' list, the words of the table, the key, the options, the closures that make the trace, the context of
// the call they read and a new answer. Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import type { MaskHold } from './sceneMaskHold.ts'
import { ensureSceneTrace, type TracedWorld } from './sceneTraceResources.ts'
import { fileOf, testHold, worldFileOf, worldOf } from './sceneTraceTable.fixture.ts'

/** A trace of `file` for three placements and `world`, made then found held at every call: the same answer, nothing allocated. */
function foundHeld(
  name: string,
  device: GPUDevice,
  hold: MaskHold,
  file: RayTracing,
  world: TracedWorld | undefined,
  copies: boolean,
) {
  const made = ensureSceneTrace(undefined, device, file, 3, world, hold, copies).sceneTrace
  assert.ok(made, `${name}: made`)
  const found = ensureSceneTrace(made, device, file, 3, world, hold, copies)
  assert.equal(found.sceneTrace, made, `${name}: the held trace`)
  let other = 0
  const bytes = grown(() => {
    if (ensureSceneTrace(made, device, file, 3, world, hold, copies) !== found) other++
  }, [ensureSceneTrace])
  assert.equal(other, 0, `${name}: the same answer at every image`)
  assert.ok(bytes < SAMPLES, `${name}: ${bytes} bytes over ${SAMPLES} images`)
  return made
}

test('a scene trace found held at every image is answered allocating nothing; more room, another file, made again', (t) => {
  const hold = testHold(t)
  const device = fakeDevice().device
  const file = fileOf()
  const plain = foundHeld('a file without a world', device, hold, file, undefined, false)
  foundHeld(
    'a world DAG’s cells, copies drawn',
    device,
    hold,
    worldFileOf(),
    worldOf(3, 1, () => false),
    true,
  )
  // Room for four placements: a fifth makes it again, and another file too.
  const grownTrace = ensureSceneTrace(plain, device, file, 5, undefined, hold).sceneTrace
  assert.ok(grownTrace && grownTrace !== plain && grownTrace.capacity === 8, 'room for eight')
  const other = ensureSceneTrace(grownTrace, device, fileOf(), 5, undefined, hold).sceneTrace
  assert.ok(other && other !== grownTrace, 'another file')
})
