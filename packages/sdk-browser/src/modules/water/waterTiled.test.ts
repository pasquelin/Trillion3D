// An image of thin water on the kit's device: with the depth pass and a scene the water sees as it was lit, no pass of the water copies
// the scene, each that draws over it runs on the lists of its tiles, and nothing is made from one image to the next; what
// asks a whole copy — the setting off, a copy at half its size, the fog behind the water, a camera that may cross the
// surface — still has it; the tiles' buffers go with the water's other targets, and a scene without water holds none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDLE_KEEP_IMAGES } from '../../gpu/core/idleKeep.ts'
import { waterSession } from './waterSession.fixture.ts'
import { waterBytes } from './waterBytes.ts'
import { WATER_AT } from './waterLayout.ts'
import { releaseWaterTargets, waterTileVelocityWanted } from './waterTargets.ts'
import { openWaterFrame } from './passes/waterFrame.ts'
import { waterViewOf, type WaterView } from './waterView.ts'
import { WATER_PASS, VELOCITY_PASS } from '../../diagnostic/time/stage/passLabels.ts'

/** What `device`'s encoders are asked of the water: the draws and dispatches over the view or a list, by pass, and the whole
 *  copies from or into one of its textures; and the groups, textures and buffers made. */
function watchWater(device: GPUDevice) {
  const seen = { view: [] as string[], listed: [] as string[], copies: [] as string[], made: 0 }
  for (const make of ['createBindGroup', 'createTexture', 'createBuffer'] as const) {
    const made = device[make].bind(device) as (descriptor: unknown) => unknown
    Object.assign(device, { [make]: (descriptor: unknown) => (seen.made++, made(descriptor)) })
  }
  const create = device.createCommandEncoder.bind(device)
  device.createCommandEncoder = (descriptor) => {
    const encoder = create(descriptor)
    const watch = (pass: object, label = '', whole: string, indirect: string) => {
      const calls = pass as Record<string, (...args: unknown[]) => unknown>
      if (!label.startsWith(WATER_PASS) && label !== VELOCITY_PASS) return
      for (const [name, into] of [
        [whole, seen.view],
        [indirect, seen.listed],
      ] as const) {
        const call = calls[name]!.bind(pass)
        calls[name] = (...args) => (into.push(label), call(...args))
      }
    }
    const [render, compute] = [encoder.beginRenderPass, encoder.beginComputePass].map((begin) =>
      begin.bind(encoder),
    ) as [typeof encoder.beginRenderPass, typeof encoder.beginComputePass]
    encoder.beginRenderPass = (asked) => {
      const pass = render(asked)
      watch(pass, asked.label, 'draw', 'drawIndirect')
      return pass
    }
    encoder.beginComputePass = (asked) => {
      const pass = compute(asked)
      watch(pass, asked?.label, 'dispatchWorkgroups', 'dispatchWorkgroupsIndirect')
      return pass
    }
    const copy = encoder.copyTextureToTexture.bind(encoder)
    encoder.copyTextureToTexture = (from, to, extent) => {
      for (const { texture } of [from, to])
        if (texture.label.startsWith(WATER_PASS)) seen.copies.push(texture.label)
      copy(from, to, extent)
    }
    return encoder
  }
  return seen
}

const COPY = 'Trillion3D water scene copy'

test('an image of water copies nothing of the scene: what is laid on it is drawn on the lists of its tiles', async () => {
  const session = waterSession({}, true, undefined, { temporalAntialiasing: true })
  const seen = watchWater(session.gpu.device)
  try {
    await session.backend.prepare()
    await session.draw(3)
    assert.ok(
      !seen.view.includes(COPY),
      'nor in the images before the program of the vectors lands',
    )
    seen.view.length = seen.listed.length = 0
    await session.draw(4)
    assert.equal(session.rt.blendState.waterTargets!.paramInts[WATER_AT.filters + 3], 1)
    assert.deepEqual(seen.copies, [])
    assert.ok(!seen.view.includes(COPY), 'no draw of a copy over the view')
    // The scene's depth under the water's, the water's colour and its depth over the scene's.
    const laid = seen.listed.filter((label) => label === COPY).length,
      images = seen.view.filter((label) => label === 'Trillion3D water tiles').length / 4
    assert.ok(images > 0, 'the tiles are marked, listed, grown and counted')
    assert.equal(laid, 3 * images)
    // The water's vectors then its identifiers, in the surfaces' pass: over the tiles, but for the surfaces' own dispatch.
    const over = (into: string[]) => into.filter((label) => label === VELOCITY_PASS).length
    assert.equal(over(seen.listed), 2 * images)
    assert.equal(over(seen.view), images)
  } finally {
    await session.close()
  }
})

test('from one image to the next, over the two colour targets that trade places, the water makes no group nor target', async () => {
  const session = waterSession()
  const seen = watchWater(session.gpu.device)
  try {
    await session.backend.prepare()
    await session.draw(6)
    const { rt } = session,
      device = rt.gpu.device!,
      other = rt.gpu.hdrTexture!.createView(),
      own = rt.gpu.hdrView!
    const opened = () => openWaterFrame(rt, device, {} as GPUCommandEncoder)!
    const first = opened(),
      { scene } = first
    rt.gpu.hdrView = other
    const second = opened().scene
    assert.notEqual(second, scene)
    const { made } = seen
    for (let image = 0; image < 4; image++) {
      rt.gpu.hdrView = image & 1 ? other : own
      const frame = opened()
      assert.equal(frame, first, 'one record for the images')
      assert.equal(frame.scene, image & 1 ? second : scene)
    }
    assert.equal(seen.made, made)
    rt.gpu.hdrView = own
  } finally {
    await session.close()
  }
})

test("the water's vectors over its tiles are asked only where an image can dispatch them", async () => {
  const tiles = (gpu: { computePipelines: { compute: { entryPoint?: string } }[] }) =>
    gpu.computePipelines.filter(({ compute }) => compute.entryPoint === 'waterTileVelocity').length
  for (const [settings, water, made] of [
    [{}, true, 1],
    [{}, false, 0],
    [{ thinWaterVelocityOutputPass: 'none' }, true, 0],
    [{ thinWaterTiledSceneColorCopy: false }, true, 0],
    [{ thinWaterDepthPrepass: false }, true, 0],
    [{ thinWaterRefractionDownsample: 2 }, true, 0],
  ] as const) {
    const session = waterSession(settings, water)
    try {
      await session.backend.prepare()
      assert.equal(tiles(session.gpu), 0, 'the opening compiles none')
      await session.draw(3)
      assert.equal(tiles(session.gpu), made, JSON.stringify(settings))
    } finally {
      await session.close()
    }
  }
})

test('the scene is copied whole where the water does not see it as it was lit, and where the setting is off', async () => {
  for (const settings of [
    { thinWaterTiledSceneColorCopy: false },
    { thinWaterRefractionDownsample: 2 },
    { thinWaterUnderwaterFogWhenCameraIsAboveWater: true },
  ]) {
    const session = waterSession(settings)
    const seen = watchWater(session.gpu.device)
    try {
      await session.backend.prepare()
      await session.draw(3)
      const said = JSON.stringify(settings)
      assert.equal(session.rt.blendState.waterTargets!.paramInts[WATER_AT.filters + 3], 0, said)
      assert.ok(seen.copies.length, said)
      assert.ok(seen.view.includes(COPY), said)
      assert.equal(waterTileVelocityWanted(session.rt), false, said)
    } finally {
      await session.close()
    }
  }
  const session = waterSession()
  try {
    await session.backend.prepare()
    await session.draw(3)
    const { rt } = session
    const opened = () => openWaterFrame(rt, rt.gpu.device!, {} as GPUCommandEncoder)!.tiled
    assert.equal(opened(), true)
    const view = waterViewOf(rt) as WaterView
    view.intersection = 'possibly'
    assert.equal(
      opened(),
      false,
      'the clouds are laid on the copy for a camera that may cross the surface',
    )
  } finally {
    await session.close()
  }
})

test("the copy of the scene's depth is made once for a hundred crossings of the surface, and given back a pause after the last copy", async () => {
  const session = waterSession()
  try {
    await session.backend.prepare()
    await session.draw(3)
    const { rt, gpu } = session,
      device = rt.gpu.device!,
      own = rt.gpu.hdrView!,
      other = rt.gpu.hdrTexture!.createView()
    const copies = () =>
      gpu.textures.filter(({ label }) => label === 'Trillion3D water scene depth')
    /** Two images over the two colour targets by turns, the camera crossing the surface or not. */
    const images = (crossing: boolean) => {
      for (const hdr of [own, other]) {
        rt.run.frame++
        if (crossing) (waterViewOf(rt) as WaterView).intersection = 'possibly'
        rt.gpu.hdrView = hdr
        const { tiled, targets, scene } = openWaterFrame(rt, device, {} as GPUCommandEncoder)!
        assert.equal(tiled, !crossing)
        assert.equal(scene.tiled, tiled)
        if (!tiled) assert.ok(targets.sceneDepth)
      }
      rt.gpu.hdrView = own
    }
    images(false)
    assert.equal(copies().length, 0, 'none where the scene is never copied')
    images(true)
    images(false)
    let made = 0
    const group = device.createBindGroup.bind(device)
    device.createBindGroup = (asked) => (made++, group(asked))
    for (let crossing = 0; crossing < 100; crossing++) images(crossing % 2 === 0)
    assert.equal(copies().length, 1, 'one for all of them')
    assert.equal(made, 0, 'and no group made again')
    const targets = rt.blendState.waterTargets!,
      copiedAt = rt.run.frame - 2
    images(false)
    rt.run.frame = copiedAt + IDLE_KEEP_IMAGES - 3
    images(false)
    assert.ok(targets.sceneDepth, 'held for the pause')
    images(false)
    assert.equal(targets.sceneDepth, undefined, 'then given back')
    assert.equal(targets.sceneAside, undefined, 'with the groups that name it')
    await session.draw(2)
    assert.ok(copies().every((copy) => gpu.destroyed.includes(copy as never)))
    images(true)
    assert.equal(copies().length, 2, 'made again by the next copy')
  } finally {
    await session.close()
  }
})

test("the tiles' buffers are counted, and given back with the water's other targets; a scene without water holds none", async () => {
  const session = waterSession(),
    dry = waterSession({}, false)
  try {
    for (const { backend, draw } of [session, dry]) {
      await backend.prepare()
      await draw(3)
    }
    assert.equal(dry.rt.blendState.waterTargets, undefined)
    assert.equal(waterBytes(dry.rt, 640, 640), 0)
    assert.equal(dry.waterCommands(), 0)
    const { rt } = session,
      targets = rt.blendState.waterTargets!,
      { width, height } = targets
    const owned = Object.values(targets).filter(
      (held): held is GPUBuffer => !!held && typeof held === 'object' && 'mapState' in held,
    )
    const named = [
      ...[targets.tileMask, targets.tileList, targets.tileGrown, targets.tileArgs],
      ...[targets.tileDraws, targets.tileDispatch, targets.tileCount, targets.params],
    ]
    assert.ok(owned.every((buffer) => named.includes(buffer)))
    const textures = [
      ...[targets.sceneColor, targets.waterDepth, targets.mask],
      ...[targets.normals, targets.specular, ...(targets.sun ? [targets.sun] : [])],
    ]
    const texels: Record<string, number> = { rgba16float: 8, r32float: 4, depth32float: 4 }
    // The copy of the scene's depth, counted ahead: these images copy nothing.
    assert.equal(targets.sceneDepth, undefined)
    const bytes =
      targets.sceneColor.width * targets.sceneColor.height * texels.r32float! +
      textures.reduce(
        (sum, t) =>
          sum + t.width * t.height * (texels[t.format] ?? (t.format === 'r8unorm' ? 1 : 4)),
        0,
      ) +
      named.reduce((sum, buffer) => sum + buffer.size, 0)
    // A buffer a program binds is made a multiple of 16 bytes: the most each can pass its count.
    const past = bytes - waterBytes(rt, width, height)
    assert.ok(
      past >= 0 && past < 16 * named.length,
      `${bytes} bytes held, ${past} more than counted`,
    )
    releaseWaterTargets(rt.blendState, rt.gpu.device!)
    await session.draw(2)
    for (const held of [...named, ...textures])
      assert.ok(session.gpu.destroyed.includes(held as never), `${held.label} is given back`)
  } finally {
    await session.close()
    await dry.close()
  }
})
