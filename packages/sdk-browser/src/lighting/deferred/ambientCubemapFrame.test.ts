// The ambient cubemap of an image (`ambientCubemapFrame.ts`): on only for a cube whose colour is not black, its texture the cube's mip
// chain in half floats filtered on the GPU over images until whole, its colour the tint times the intensity, kept while the data is the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { AMBIENT_CUBEMAP_RULES } from '../../../../sdk-core/src/contracts/ambientCubemapOptions.ts'
import { writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { holdDeviceTenure } from '../../gpu/core/deviceTenure.ts'
import { cubePeakKernel } from '../../modules/sky/kit.fixture.ts'
import { CUBE_FILTER } from './ambientCubemapFilterText.ts'
import {
  ambientCubemapOn,
  ambientCubemapPending,
  ambientCubemapResources,
  ambientCubemapStandIn,
  releaseAmbientCubemap,
} from './ambientCubemapFrame.ts'
import { NO_GATE } from './gatedDevice.fixture.ts'

const SIZE = 16
const cube = (value = 0.5) => ({
  size: SIZE,
  texels: new Float32Array(6 * SIZE * SIZE * 3).fill(value),
})
const LABEL = 'Trillion3D ambient cubemap'

/** A runtime of the parts the frame reads: the context's cube and settings, the device. */
function runtime(settings: Parameters<typeof resolveSettings>[1], data?: ReturnType<typeof cube>) {
  const gpu: ReturnType<typeof fakeDevice> = fakeDevice({
    ...BACKEND,
    kernel: cubePeakKernel(() => gpu.textureWrites),
  })
  const rt = {
    context: { ...resolveSettings(AMBIENT_CUBEMAP_RULES, settings), ambientCubemap: data },
    lights: {},
    gpu: { device: gpu.device },
    run: { gate: NO_GATE },
  } as unknown as WebgpuPagesRuntime
  return { rt, gpu }
}

/** The images it takes for the chain to be whole — another than the one bound at `other` where it
 *  is given —, the kernels' compile awaited between two. */
async function untilWhole(rt: WebgpuPagesRuntime, other?: GPUTextureView) {
  for (let image = 1; image < 10_000; image++) {
    const bound = ambientCubemapResources(rt, true)
    if (bound && bound.view !== other) return { bound, images: image }
    await new Promise((resolve) => setTimeout(resolve))
  }
  throw new Error('the chain never became whole')
}

test('the image has the light only for a cube whose colour is not black', () => {
  assert.equal(ambientCubemapOn(runtime({}).rt), false)
  assert.equal(ambientCubemapOn(runtime({}, cube()).rt), true)
  assert.equal(ambientCubemapOn(runtime({ ambientCubemapIntensity: 0 }, cube()).rt), false)
  const black = { ambientCubemapTintRed: 0, ambientCubemapTintGreen: 0, ambientCubemapTintBlue: 0 }
  assert.equal(ambientCubemapOn(runtime(black, cube()).rt), false)
  const { rt, gpu } = runtime({ ambientCubemapIntensity: 0 }, cube())
  assert.equal(ambientCubemapResources(rt, true), undefined)
  assert.equal(gpu.textures.length, 0)
})

test('the cube is a texture of its mip chain in half floats, every texel of every face filtered once, and kept while the data is the same', async () => {
  const data = cube()
  const { rt, gpu } = runtime({}, data)
  assert.equal(ambientCubemapResources(rt, false), undefined)
  assert.equal(gpu.textures.length, 0, 'a view that is not lit makes nothing')
  assert.equal(ambientCubemapOn(rt), true)
  const { bound } = await untilWhole(rt)
  assert.ok(bound.view)
  const made = gpu.textures.filter((texture) => texture.label === LABEL)
  assert.equal(made.length, 1)
  assert.deepEqual([made[0].width, made[0].height, made[0].depthOrArrayLayers], [SIZE, SIZE, 6])
  assert.equal(made[0].format, 'rgba16float')
  assert.equal(made[0].mipLevelCount, 5)
  assert.ok(made[0].usage & GPUTextureUsage.STORAGE_BINDING, 'the kernel writes it')
  // The cube goes up whole as full floats, a write a face, once: the cube that found its peak is the chain's source.
  assert.equal(gpu.textureWrites.length, 6)
  assert.ok(
    gpu.textureWrites.every(
      (write) => (write.destination.texture as { label?: string }).label === 'Trillion3D cube peak',
    ),
  )
  // Each texel of each face of each mip is the target of one thread of one chunk.
  const texels = new Map<string, number>()
  const at = CUBE_FILTER.at
  for (const write of gpu.writes) {
    if (write.buffer.label !== `${LABEL} records`) continue
    const record = new Uint32Array(writtenBytes(write).slice().buffer)
    const key = `${record[at.counts]}/${record[at.counts + 2]}`
    texels.set(key, (texels.get(key) ?? 0) + record[at.counts] * record[at.span + 1])
  }
  assert.equal(texels.size, 30)
  for (const [key, count] of texels) assert.equal(count, Number(key.split('/')[0]) ** 2, key)
  const written = gpu.writes.length
  assert.equal(ambientCubemapPending(rt), false)
  assert.ok(ambientCubemapResources(rt, true))
  assert.equal(gpu.writes.length, written, 'nothing is filtered again')
  assert.equal(gpu.textures.filter((texture) => texture.label === LABEL).length, 1)
})

test('a cube given again over the same texels, written in place, is measured and filtered again', async () => {
  const texels = cube(0.5).texels
  const { rt, gpu } = runtime({}, { size: SIZE, texels })
  const { bound } = await untilWhole(rt)
  // Brighter now than a half float holds: only a peak measured again rescales it.
  texels.fill(1e5)
  rt.context.ambientCubemap = { size: SIZE, texels }
  await untilWhole(rt, bound.view)
  assert.equal(gpu.textureWrites.length, 12, 'its faces up again for its peak')
  assert.equal(gpu.textures.filter((texture) => texture.label === LABEL).length, 2, 'a chain again')
  assert.ok(rt.lights.ambientCubemap!.held!.light > 1, 'fitted to a half float by its new peak')
})

test('the colour written is the tint times the intensity', async () => {
  const { rt, gpu } = runtime(
    {
      ambientCubemapTintRed: 0.5,
      ambientCubemapTintBlue: 2,
      ambientCubemapIntensity: 3,
    },
    cube(),
  )
  await untilWhole(rt)
  const colour = gpu.writes
    .filter((write) => write.buffer.label === 'Trillion3D ambient cubemap colour')
    .at(-1)!
  assert.deepEqual([...colour.data], [1.5, 3, 6, 0])
})

// The stand-in a program binds where the image has no cube is the device's tenure's: every session
// on the device binds the one, the next session after a close too, and the tenure's end destroys
// it, never a session's close, whose sweep named it forgotten when each handle made its own.
test("the stand-in of no cube is one in the device's tenure: every session binds it, its end destroys it", () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const [first, second] = [0, 1].map(() => claimGpuDevice(gpu.device, deviceOwner()))
  const standIn = ambientCubemapStandIn(first.device)
  assert.equal(ambientCubemapStandIn(second.device), standIn, 'one for every session')
  const labels = ['Trillion3D no ambient cubemap', 'Trillion3D no ambient cubemap colour']
  const gone = () => labels.filter((label) => gpu.destroyed.some((made) => made.label === label))
  first.release()
  second.release()
  assert.deepEqual(gone(), [], 'kept past the sessions while the world holds the device')
  world()
  assert.deepEqual(gone(), labels, "destroyed at the tenure's end")
})

test('a cube taken away leaves the image without the light, and the session end releases the state', async () => {
  const { rt } = runtime({}, cube())
  await untilWhole(rt)
  ;(rt.context as { ambientCubemap?: unknown }).ambientCubemap = undefined
  assert.equal(ambientCubemapOn(rt), false)
  assert.equal(ambientCubemapResources(rt, true), undefined)
  assert.equal(ambientCubemapPending(rt), false)
  releaseAmbientCubemap(rt)
  assert.equal(rt.lights.ambientCubemap, undefined)
})

test('a new picture is measured behind the cube held: the image keeps the cube it had and is drawn again until the peak is back', async () => {
  const { rt } = runtime({}, cube())
  const { bound } = await untilWhole(rt)
  ;(rt.context as { ambientCubemap?: unknown }).ambientCubemap = cube(2)
  const meanwhile = ambientCubemapResources(rt, true)
  assert.equal(meanwhile?.view, bound.view, 'the cube held is still bound')
  assert.equal(ambientCubemapPending(rt), true, 'the image is drawn again')
})

test('a picture given up before its peak is back destroys its float cube at once', () => {
  const { rt, gpu } = runtime({}, cube())
  ambientCubemapResources(rt, true)
  const measure = gpu.textures.find((texture) => texture.label === 'Trillion3D cube peak')!
  assert.ok(!gpu.destroyed.includes(measure), 'alive while its kernels compile')
  ;(rt.context as { ambientCubemap?: unknown }).ambientCubemap = cube(2)
  ambientCubemapResources(rt, true)
  assert.ok(gpu.destroyed.includes(measure))
})

test('back to the cube held before the one measured had its peak, the measured one is given up: no float cube is left held', async () => {
  const { rt, gpu } = runtime({}, cube())
  await untilWhole(rt)
  const held = (rt.context as { ambientCubemap?: unknown }).ambientCubemap
  ;(rt.context as { ambientCubemap?: unknown }).ambientCubemap = cube(2)
  ambientCubemapResources(rt, true)
  const measure = gpu.textures.filter((texture) => texture.label === 'Trillion3D cube peak').at(-1)!
  assert.ok(!gpu.destroyed.includes(measure), 'alive while its peak is awaited')
  ;(rt.context as { ambientCubemap?: unknown }).ambientCubemap = held
  ambientCubemapResources(rt, true)
  assert.ok(gpu.destroyed.includes(measure))
})

test('an image that is not lit keeps the cube last bound: the next lit image binds it, not a black stand-in, while a new picture is measured', async () => {
  const { rt } = runtime({}, cube())
  const { bound } = await untilWhole(rt)
  ;(rt.context as { ambientCubemap?: unknown }).ambientCubemap = cube(2)
  assert.equal(ambientCubemapResources(rt, false), undefined)
  assert.equal(ambientCubemapResources(rt, true)?.view, bound.view)
})
