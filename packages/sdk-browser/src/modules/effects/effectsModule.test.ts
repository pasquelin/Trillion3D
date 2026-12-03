// The post effects are a module, on by default, a part for each kind: a world that says nothing
// draws its chain as it always did; switched off, or a part off, a pass of those kinds is a
// declaration the frame passes by — no pass, no target, no program, its code never asked —, kept in
// the chain in its place; its stop gives back what the GPU holds of those kinds, its start draws
// the same passes again. The effects' code is asked only when a pass of the chain can draw, and
// the post-process materials the chain holds draw without it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { EFFECTS_MODULE } from '../../../../sdk-core/src/modules/effects/descriptor.ts'
import { createWorldEffects } from '../../../../sdk-core/src/world/effect/defaultChain.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'
import type { EffectChain, EffectKind } from '../../../../sdk-core/src/world/effect/chain.ts'
import type { MotionBlur } from '../../../../sdk-core/src/world/effect/motionBlur.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createWorldSettings } from '../../session/world/settings.ts'
import { frameFamilies } from '../../session/frameFamilies.ts'
import { families } from '../../session/host/families.ts'
import { materialsAt } from '../../frame/render/encodeBlendables.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createEffectsGate, type EffectsGate } from './world/gate.ts'
import { createEffectsLife } from './world/effectsLife.ts'
import { createKindSettings } from './kindSettings.ts'
import { releaseEffects } from './release.ts'
import { viewGpu } from '../../frame/backend/state/view.ts'
import { input, loaded, recorder } from './webgpuEffects.fixture.ts'

const EVERY_KIND: EffectKind[] = ['bloom', 'depthOfField', 'motionBlur', 'outline']

/** A world's chain under its modules, its settings read live: the kinds its frame draws, whether a
 *  frame asks the effects' code, the kinds handed to the session's release. */
function worldOf(t: TestContext, chain: EffectChain = createWorldEffects()) {
  const settings = createWorldSettings()
  const gate = createEffectsGate((field) => settings.get(field as never))
  const released: string[][] = []
  const life = createEffectsLife(gate, chain, (off) => void released.push([...off]))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { effects: life },
  })
  t.after(() => modules.dispose())
  const kinds = createKindSettings()
  return {
    chain,
    gate,
    settings,
    modules,
    released,
    drawn: () => kinds.drawn(chain.passes, { effectsGate: gate }, []).map((pass) => pass.kind),
    asks: () => frameFamilies({ effects: chain, effectsGate: gate }).includes('effects'),
  }
}

/** An outline of one object: a pass that draws. */
const outlined = () => effect.outline({ objects: [new Object3D()] })

test('the effects module is on by default, a part for each kind of pass', () => {
  assert.deepEqual(
    [EFFECTS_MODULE.name, EFFECTS_MODULE.enabledByDefault, EFFECTS_MODULE.requires],
    ['effects', true, []],
  )
  assert.deepEqual([...EFFECTS_MODULE.parts].sort(), EVERY_KIND)
})

test('no word: the chain draws as it always did and the frame asks its code', (t) => {
  const world = worldOf(t)
  const { enabled, by } = world.modules.page.state('effects')
  assert.deepEqual([enabled, by], [true, 'default'])
  assert.deepEqual(world.drawn(), ['motionBlur', 'bloom'], 'the default chain, in its order')
  assert.equal(world.asks(), true)
  assert.deepEqual(world.released, [], 'nothing given back')
})

test('off: no pass draws and nothing is asked, the chain kept declared, the GPU given back', (t) => {
  const world = worldOf(t)
  const revision = world.chain.revision
  world.modules.page.set('effects', false)
  assert.deepEqual(Object.values(world.gate.kinds), [false, false, false, false])
  assert.deepEqual([world.drawn(), world.asks()], [[], false])
  assert.deepEqual(world.released, [EVERY_KIND], 'every kind given back, once')
  assert.ok(world.chain.revision > revision, 'the next image is drawn without them')
  // A pass made and added while off is a declaration: kept in its place, nothing drawn nor asked.
  world.chain.add(effect.depthOfField({ focusDistance: 5 }))
  assert.deepEqual([world.chain.size, world.drawn(), world.asks()], [3, [], false])
  world.modules.page.set('effects', true)
  assert.deepEqual(world.drawn(), ['motionBlur', 'bloom', 'depthOfField'], 'as declared')
  assert.equal(world.asks(), true)
  assert.equal(world.released.length, 1, 'a start gives nothing back')
})

test('a part off skips its kind alone; back on, the chain draws in its order', (t) => {
  const world = worldOf(t)
  world.chain.add(outlined())
  world.modules.page.set('effects', { motionBlur: false })
  assert.deepEqual(world.drawn(), ['bloom', 'outline'])
  assert.deepEqual(world.released, [['motionBlur']], 'that kind alone given back')
  world.modules.page.set('effects', { motionBlur: true })
  assert.deepEqual(world.drawn(), ['motionBlur', 'bloom', 'outline'])
})

test("the editor's object keeps its outline under a project that switches the effects off", (t) => {
  const world = worldOf(t)
  const selection = outlined()
  world.chain.add(selection)
  world.modules.page.set('effects', false)
  world.modules.page.editor.set('effects', { bloom: false, depthOfField: false, motionBlur: false })
  const { enabled, by, parts } = world.modules.page.state('effects')
  assert.deepEqual([enabled, by, parts.outline !== false], [true, 'editor', true])
  assert.deepEqual([world.drawn(), world.asks()], [['outline'], true])
  selection.objects = []
  assert.equal(world.asks(), false, 'no selection: nothing to draw, nothing asked')
})

test('the code is asked only while a pass can draw: its kind on, not idle, its quality not off', (t) => {
  const world = worldOf(t)
  world.settings.set('bloomQuality', 'off', 'page')
  world.settings.set('motionBlurQuality', 'off', 'page')
  assert.equal(world.asks(), false, 'every quality off')
  world.settings.set('motionBlurQuality', 'high', 'page')
  assert.equal(world.asks(), true, 'read live: one quality on again')
  ;(world.chain.passes[0] as MotionBlur).amount = 0
  assert.equal(world.asks(), false, 'an idle blur draws nothing')
  world.settings.set('motionBlurAmountOverride', 0.5, 'page')
  assert.equal(world.asks(), true, "the view's strength makes it draw")
  assert.ok(frameFamilies({ effects: world.chain }).includes('effects'), 'no world: any pass asks')
})

/** A runtime whose one view holds `effects`, the gate `gate` its context's. */
const runtimeOf = (effects: unknown, gate: EffectsGate) => {
  const main = {}
  return {
    gpu: { effects },
    views: { main, active: main, persistent: [] },
    context: { effectsGate: gate },
  } as unknown as WebgpuPagesRuntime
}

/** A gate whose kinds `off` are switched off. */
function gateOff(off: readonly EffectKind[]) {
  const gate = createEffectsGate(() => undefined)
  for (const kind of off) gate.kinds[kind] = false
  return gate
}

/** A chain on the kit's device and a bloom it draws: a draw, its render passes. */
async function bloomOf() {
  const made = await loaded()
  const { encoder, passes } = recorder(made.gpu)
  const bloom = effect.bloom()
  const draw = () =>
    made.effects.encode(encoder, [bloom], input, 64, 32, made.frame(encoder, 64, 32))
  return { ...made, passes, draw }
}

/** The bloom of `bloomOf` drawn once its programs landed: the render passes of that image. */
async function drawnOnce({ effects, passes, draw }: Awaited<ReturnType<typeof bloomOf>>) {
  draw()
  await effects.settled()
  passes.length = 0
  draw()
  return passes.length
}

test('a part off gives back what its kind holds; on again, it draws the same passes', async () => {
  const made = await bloomOf()
  const { gpu, effects } = made
  const before = await drawnOnce(made)
  assert.ok(effects.bytes > 0)
  assert.equal(releaseEffects(runtimeOf(effects, gateOff(['bloom'])), ['bloom'], viewGpu), true)
  assert.deepEqual([effects.bytes, effects.drawsKind('bloom')], [0, false], 'all let go')
  destroyRetired(gpu.device)
  const bloomed = gpu.textures.filter((texture) => texture.label === 'Trillion3D bloom')
  assert.ok(bloomed.length > 0)
  for (const texture of bloomed) assert.ok(gpu.destroyed.includes(texture), texture.label)
  assert.equal(await drawnOnce(made), before, 'made again: the same passes')
})

test("the chain's pass targets go once no kind before tone mapping is left", async () => {
  const { gpu, effects, frame } = await loaded()
  const { encoder } = recorder(gpu)
  const chain = [effect.bloom(), effect.bloom()]
  const draw = () => effects.encode(encoder, chain, input, 64, 32, frame(encoder, 64, 32))
  draw()
  await effects.settled()
  draw()
  const held = effects.bytes
  assert.equal(effects.release(['outline']), false, 'a kind it holds none of')
  assert.equal(effects.bytes, held, 'the first bloom’s target kept for the second')
  assert.equal(effects.release(['bloom']), true)
  assert.equal(effects.bytes, 0, 'the target the first bloom wrote given back too')
})

test('the module off gives back the whole chain of each view', async () => {
  const made = await bloomOf()
  await drawnOnce(made)
  const rt = runtimeOf(made.effects, gateOff(EVERY_KIND))
  assert.equal(releaseEffects(rt, ['bloom', 'motionBlur'], viewGpu), true)
  assert.equal(rt.gpu.effects, undefined, 'the chain itself given back')
})

test('a kind let go while its programs are on their way holds nothing once they land', async () => {
  const { effects, draw } = await bloomOf()
  draw()
  const arriving = effects.settled()
  assert.equal(effects.loading, true)
  effects.release(['bloom'])
  await arriving
  assert.deepEqual([effects.drawsKind('bloom'), effects.bytes, effects.loading], [false, 0, false])
})

test('the post-process materials draw without the effects code', (t) => {
  const asked = t.mock.method(families.effects, 'get', () => undefined)
  const chain = createWorldEffects()
  chain.blendables.add(material.postProcess({ blendableLocation: 'sceneColorBeforeBloom' }))
  const rt = { context: { effects: chain }, gpu: {} } as unknown as WebgpuPagesRuntime
  const at = materialsAt(rt, fakeDevice().device, 'sceneColorBeforeBloom')
  assert.equal(at?.materials.length, 1)
  assert.ok(at?.posts, "the view's materials, made at once")
  assert.equal(asked.mock.callCount(), 0, 'the effects code never asked')
})
