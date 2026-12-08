// The sun's light pattern for the volumetric fog on the tests' device, in the frame's order — the
// image's clocks taken, the function encoded, the image's time stamped once drawn
// (`clockedView`), the next hold asking (`sunFogWaiting`): a function drawn where none was is taken in
// by the volume over its history's horizon, the view drawn for that many images, then at rest — the
// clock its graph reads restarting none of it —; a function whose graph reads the world's
// time draws the view again while that time moved since the view's last image — neither paused nor
// while a reference stands it (`clockMoves`) —; a world resumed after a paused image draws it again;
// a view that draws no light pattern, or a world whose light patterns module is off, none; and an
// image whose sun wears none any more gives its texture and its material's block back at once, the
// view drawn while the volume takes the stand-in in, then the rest of the view's state, its
// programs kept by the device: worn again, it is drawn at once. Its program compiling after the
// session's first image holds no frame: the sun drawn plain, a page's read waiting for it and its
// landing drawing the view again, the hold asking nothing for it.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired } from '../../../gpu/core/frameRetire.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { lightPatternIdOf } from '../../../../../sdk-core/src/world/material/lightPatternMaterial.ts'
import type { ResolvedVolumetricFog } from '../../../../../sdk-core/src/scene/core/fogVolumetric.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { CAUSE, STANDING_ASKS } from '../../../diagnostic/why/names.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
} from '../../../lighting/deferred/compileLedger.ts'
import { clockedView } from '../../../materials/graph/clocks.fixture.ts'
import { historyHorizon } from '../../../lighting/fog/layout.ts'
import { fogSettingsOf } from '../../../frame/render/fogSettings.ts'
import { encodeSunFogFunction, sunFogWaiting } from './frame.ts'
import { gcOf } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'

/** The collector, run where a busy machine's may run it. */
const collect = gcOf()

/** The compiles of the pipelines asked land, and the collector runs meanwhile, as it may on a busy
 *  machine: what the view draws is held by what wears it, never by the test's own scope. */
const landed = async () => {
  await new Promise((resolve) => setTimeout(resolve, 20))
  collect()
}

/** A sun wearing a light pattern whose graph reads the world's time, the volume of a fog over a
 *  camera at the origin looking down -z, on the tests' device: `image` encodes the function in the
 *  frame's order (`clockedView`). */
function sunUnderFog() {
  const graph = material.graph('lightPattern')
  graph.output('emissive', graph.multiply(graph.constant(1, 1, 1), graph.time()))
  const pulse = material.lightPattern({ graph })
  // The sun holds the material it wears, as a Light holds the one it wears
  // (`lightPatternSettings.ts`: the Light's state keeps `material`): its record names it by an id, held
  // weakly (`lightPatternMaterialOf`), so a material nothing holds is let go.
  const sun = {
    kind: 'directional',
    direction: [0, -1, 0],
    lightPattern: lightPatternIdOf(pulse),
    wears: pulse,
  }
  const rt = {
    context: {},
    gpu: { targetSize: [64, 64] },
    run: { frame: 1 },
    views: { active: { overrides: { lightPatterns: true } } },
    lights: {
      lampsOn: true,
      store: {
        count: 1,
        ids: ['sun'],
        lightPatternCount: 1,
        forwardDirectionalSlot: 0,
        light: () => sun,
      },
    },
    vis: { mapLayer: new Map() },
  } as unknown as WebgpuPagesRuntime
  // A camera at the origin looking down -z, a perspective of 90°.
  const cam = {
    eye: new Float64Array(3),
    world: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    projection: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0]),
    perspective: 1,
  } as unknown as EngineCamera
  const medium = { farEnd: 100 } as ResolvedVolumetricFog
  const gpu = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  const { device } = gpu
  const view = clockedView(rt)
  const image = () =>
    view.image(() => encodeSunFogFunction(rt, device, device.createCommandEncoder(), cam, medium))
  return { rt, gpu, view, image }
}

test('a sun whose light pattern reads the world’s time keeps the image waiting while the volume takes it in, then while it moves, neither paused nor while a reference stands it', async () => {
  const { rt, view, image } = sunUnderFog()
  image()
  await landed()
  image()
  // Drawn where its program's image drew none: the volume blends it in over its history's horizon.
  const horizon = historyHorizon(fogSettingsOf(rt))
  assert.ok(horizon > 1)
  for (let drawn = 1; drawn < horizon; drawn++) {
    assert.equal(sunFogWaiting(rt), true, `image ${drawn} of ${horizon}: the volume takes it in`)
    image()
  }
  assert.equal(
    sunFogWaiting(rt),
    false,
    'taken in, the time stood since the view’s last image: at rest',
  )
  view.step()
  assert.equal(sunFogWaiting(rt), true, 'the time moved: the view is drawn again')
  image()
  assert.equal(sunFogWaiting(rt), false, 'the world is paused: nothing waits')
  view.step()
  assert.equal(sunFogWaiting(rt), true, 'resumed')
  Object.assign(rt.run, { gate: { hold: { asks: STANDING_ASKS } } })
  assert.equal(sunFogWaiting(rt), false, 'the world’s clock stands: nothing waits')
  Object.assign(rt.run, { gate: undefined })
  Object.assign(rt.views.active.overrides, { lightPatterns: false })
  image()
  view.step()
  // The function it drew goes: the volume takes the stand-in in over its history's horizon.
  for (let drawn = 1; drawn < horizon; drawn++) {
    assert.equal(sunFogWaiting(rt), true, `image ${drawn} of ${horizon}: the volume takes it out`)
    image()
  }
  assert.equal(sunFogWaiting(rt), false, 'a view that draws no light pattern: nothing asks')
  // The view draws them again, but the light patterns module is off: the sun wears none.
  Object.assign(rt.views.active.overrides, { lightPatterns: true })
  Object.assign(rt.context, { lightPatternsGate: { drawn: false } })
  image()
  view.step()
  assert.equal(sunFogWaiting(rt), false, 'the light patterns module off: nothing asks')
})

test('an image whose sun wears none any more gives its texture and its material’s block back at once, the view drawn while the volume takes the stand-in in, then the view block', async () => {
  const { rt, gpu, image } = sunUnderFog()
  const alive = (label: string) =>
    [...gpu.buffers, ...gpu.textures].filter(
      (made) => made.label === label && !gpu.destroyed.includes(made),
    ).length
  const held = () => [
    alive('Trillion3D fog sun light pattern'),
    alive('Trillion3D fog sun light pattern view'),
    alive('Trillion3D fog sun light pattern material'),
  ]
  image()
  await landed()
  image()
  assert.deepEqual(held(), [1, 1, 1], 'drawn: the texture and both blocks')
  const horizon = historyHorizon(fogSettingsOf(rt))
  assert.ok(horizon > 1)
  // The light patterns module stops: the sun wears none.
  Object.assign(rt.context, { lightPatternsGate: { drawn: false } })
  image()
  destroyAllRetired(gpu.device)
  assert.deepEqual(held(), [0, 1, 0], 'the texture and the material’s block given back at once')
  for (let drawn = 1; drawn < horizon; drawn++) {
    assert.equal(
      sunFogWaiting(rt),
      true,
      `image ${drawn} of ${horizon}: the volume takes the stand-in in`,
    )
    image()
  }
  assert.equal(sunFogWaiting(rt), false, 'taken in: at rest')
  destroyAllRetired(gpu.device)
  assert.deepEqual(held(), [0, 0, 0], 'all given back')
  // Worn again: its program, kept by the device beyond the view's state, draws it at the first image, none compiled again.
  const compiled: string[] = []
  const compile = gpu.device.createShaderModule.bind(gpu.device)
  gpu.device.createShaderModule = (descriptor) => {
    if (descriptor.label?.startsWith('Trillion3D fog sun light pattern'))
      compiled.push(descriptor.label)
    return compile(descriptor)
  }
  Object.assign(rt.context, { lightPatternsGate: { drawn: true } })
  image()
  assert.deepEqual(held(), [1, 1, 1], 'worn again: made again and drawn at once')
  assert.deepEqual(compiled, [], 'its program kept: none compiled again')
})

test("the function's program compiling after the session's first image holds no frame: the sun drawn plain, a page's read waiting for it and its landing drawing the view again", async () => {
  const { rt, gpu, image } = sunUnderFog()
  const told: number[] = []
  Object.assign(rt.run, { gate: { resourcesChanged: (cause: number) => void told.push(cause) } })
  noteFirstImage(gpu.device)
  image()
  // Was: its compile asked by the image held every frame after it.
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for it')
  assert.equal(sunFogWaiting(rt), false, 'the hold asks nothing for it: its landing draws the view')
  const read = swapsSettled(gpu.device)
  assert.ok(read, "a page's read waits for it")
  await read
  // A turn of its own past the landing, the collector run in it: a read settled by its promises
  // alone ends in the job that drew the image, which still holds what the image read.
  await landed()
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  image()
  assert.equal(sunFogWaiting(rt), true, 'drawn: the volume takes it in')
  assert.equal(told.length, 1, 'a compiled program is only read')
})

test('the lights off, the sun lights no volume: its function drawn no more, its clock holding no image', async () => {
  const { rt, gpu, view, image } = sunUnderFog()
  image()
  await landed()
  image()
  const horizon = historyHorizon(fogSettingsOf(rt))
  for (let drawn = 1; drawn < horizon; drawn++) image()
  rt.lights.lampsOn = false
  const before = gpu.commands.length
  image()
  // Was: the sun read raw (`forwardDirectionalSlot`), its function drawn for a light the buffer holds none of.
  for (let drawn = 1; drawn < horizon; drawn++) image()
  assert.equal(
    gpu.commands.slice(before).filter((command) => command.includes('fog sun light pattern'))
      .length,
    0,
    'no pass drawn',
  )
  view.step()
  assert.equal(sunFogWaiting(rt), false, 'the time moved: its clock holds no image')
})
