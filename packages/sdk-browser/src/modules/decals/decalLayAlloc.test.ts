// The decals laid over the surfaces and their emissions added at each image allocate nothing
// (`DecalGpu.lay`, `DecalGpu.emit`): the draws and the stages read by index, the size of the scene
// too, and a draw that binds no colour atlas adds nothing to its group's identity — where each pass
// made an iterator for its draws, one for the stages of each draw and of each ready check, the pair
// its size was destructured from, and an empty list a draw. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object
// made an image weighs sixteen bytes at least. The pass records nothing: what is measured is the
// decals' own.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDecalGpu, LAID_EMITTED } from './decalGpu.ts'
import { usableDecalProgram } from './kit.fixture.ts'
import { decalRuntime, landed } from './decalRuntime.fixture.ts'

test('the decals laid and their emissions added at each image allocate nothing', async () => {
  const { device, rt } = decalRuntime(undefined)
  const gpu = createDecalGpu(device)
  const program = usableDecalProgram({ blend: 'normal' })!
  gpu.ahead(program, LAID_EMITTED)
  await landed()
  const scene = { depth: rt.gpu.depthView!, size: [4, 4] as const }
  const layer = (at: number) =>
    rt.gpu.surfaces!.colours.createView({
      dimension: '2d',
      baseArrayLayer: at,
      arrayLayerCount: 1,
    })
  const base = layer(0),
    normal = layer(1)
  const draws = [
    { program, given: gpu.given('a', program.bytes) },
    { program, given: gpu.given('b', program.bytes) },
  ]
  const pass = {
    setViewport() {},
    setScissorRect() {},
    setBindGroup() {},
    setPipeline() {},
    draw() {},
    end() {},
  }
  const encoder = { beginRenderPass: () => pass } as unknown as GPUCommandEncoder
  let drawn = 0
  const bytes = grown(() => {
    drawn = gpu.lay(encoder, base, normal, scene, draws)
    drawn += gpu.emit(encoder, rt.gpu.hdrView!, scene, draws)
  })
  assert.equal(drawn, 6, 'each draw faded, laid and its emission added')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
