// A specified cubemap given no cube copies the backdrop's picture in its place (`copyFaces`,
// `copyPanoramaFaceMain`): each face's block carries the picture's turn — its sine and cosine as the
// image shows it —, which the program that reads the copy turns the scene's directions by
// (`backdropCubeRead(…, copy.rotation.xy, …)`): a picture turned about the up axis lights the scene
// from the side the image shows it on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { COPY_CODE, COPY_LAYOUT, COPY_PANORAMA_ENTRY } from './copyWgsl.ts'
import { createCopyWords } from './captureCopy.ts'
import { copyFaces, type CubemapHolds, type CubemapShared } from './cubemapCopy.ts'
import { createCubemapPipelines } from './cubemapPipelines.ts'
import type { FilterStage } from './captureFilter.ts'
import type { SkyLightBackdrop } from './captureInputs.ts'
import { BLOCK_STRIDE, CUBE_FACES } from './layout.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import type { SkyLightTargets } from './targets.ts'

test('a picture turned about the up axis is copied turned: each face’s block carries its turn, which the copy reads its directions by', async () => {
  const { device, land, draws } = gatedDevice()
  const made = createCubemapPipelines(device, () => {})
  made.copyPanorama.ask()
  await land()
  const view = () =>
    device
      .createTexture({
        size: { width: 4, height: 4 },
        format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
      })
      .createView()
  const copy = device.createBuffer({
    size: BLOCK_STRIDE * CUBE_FACES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const t = {
    width: 4,
    blocks: { copy },
    faceTargets: Array.from({ length: CUBE_FACES }, view),
  } as unknown as SkyLightTargets
  const shared: CubemapShared = {
    device,
    failed: () => {},
    filters: {} as FilterStage,
    words: createCopyWords(),
    landed: () => {},
  }
  const h: CubemapHolds = { w: 0, shared, done: false }
  // The blocks the copy writes, read where the program reads its turn.
  const turns: number[][] = []
  const write = device.queue.writeBuffer.bind(device.queue)
  device.queue.writeBuffer = (...args: Parameters<GPUQueue['writeBuffer']>) => {
    const [buffer, , data, from = 0, bytes] = args as [
      GPUBuffer,
      number,
      ArrayBuffer,
      number,
      number,
    ]
    if (buffer === copy) {
      const floats = new Float32Array(data.slice(from, from + bytes))
      turns.push([...floats.subarray(COPY_LAYOUT.at.rotation, COPY_LAYOUT.at.rotation + 3)])
    }
    return write(...args)
  }
  // A quarter turn: sine 1, cosine 0 — never the picture as it lies.
  const picture: SkyLightBackdrop = { view: view(), version: 1, turn: [1, 0], scale: 1 }
  const input = skyLightInput(device, {})
  draws.length = 0
  copyFaces(h, device.createCommandEncoder(), t, input, picture, made)
  assert.equal(turns.length, CUBE_FACES, 'a block a face')
  for (const turn of turns) assert.deepEqual(turn, [1, 0, 1 / 4], 'the picture’s turn, then 1/side')
  assert.deepEqual(
    draws.map((draw) => draw.fragment),
    Array(CUBE_FACES).fill(COPY_PANORAMA_ENTRY),
    'each face copied by the panorama program',
  )
  // The program's read of the picture, its arguments up to the statement's end: one of them is the
  // block's turn, whatever calls stand before it.
  const program = COPY_CODE.slice(COPY_CODE.indexOf(`fn ${COPY_PANORAMA_ENTRY}`))
  const read = /backdropCubeRead\(([\s\S]*?)\);/.exec(program)?.[1] ?? ''
  assert.match(read, /(^|,)\s*copy\.rotation\.xy\s*(,|$)/, `which reads its turn there: ${read}`)
})
