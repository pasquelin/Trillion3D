// A light that changes the translucent layers' key after the session's first image — a shadowed lamp added while the camera moves, a
// rectangle, a lobe — holds no frame: its program is swapped in, as `askBlendReach` asks it at each frame's entry (`compiledOrSwapped` of
// `litSwapped`), and the layers are drawn meanwhile with the program they were drawn with (`lit`, `drawnWith`), lit without the code the new
// light needs; its landing draws the view again, and from that image on they are lit by it. Before the first image, the frames wait for it,
// as they wait for every program the first image binds. A program the device refuses is said once and wakes nothing; the layers go on
// with the program in place until its stand-in lands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createForwardVariants } from '../lighting/deferred/forwardVariants.ts'
import { FULL_CONTRACT, variantLabel } from '../lighting/deferred/contractCuts.ts'
import {
  compiledOrSwapped,
  noteFirstImage,
  pipelinesCompiling,
} from '../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import { litBlendPipelines } from './draw.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'

/** The scene before: a sun casting its shadow, no local light shadowed. */
const SUN = { ...FULL_CONTRACT, localless: true, lobeless: true }
/** The scene once a shadowed lamp is added: the local lights' shadow code too. */
const LAMP = { ...FULL_CONTRACT, lobeless: true }
const settled = () => new Promise((next) => setImmediate(next))

/** The translucent layers' programs, each its label, the first frame's (`SUN`) compiled; the others compile once `open()` is called —
 *  or once the promise `heldBy` gives one settles —, those `refused` names refused. `tick()` is one frame: its entry, as `askBlendReach`
 *  asks, then the program its layers are drawn with; `told` the causes the frame gate heard, `said` the failures said. */
async function translucentLayers(
  refused?: (label: string) => boolean,
  heldBy?: (label: string) => Promise<void> | undefined,
) {
  const device = {} as GPUDevice
  let open = () => {}
  const opened = new Promise<void>((done) => (open = done))
  const said: unknown[] = []
  const programs = await createForwardVariants(
    async (key) => {
      const label = `LIT${variantLabel(key)}`
      if (key.localless) return label
      await (heldBy?.(label) ?? opened)
      if (refused?.(label)) throw new Error(`${label} refused`)
      return label
    },
    { precompile: true, key: SUN, onFailure: (error) => void said.push(error) },
    device,
  )
  const told: number[] = []
  const gate = { resourcesChanged: (cause: number) => void told.push(cause) }
  const tick = (key: typeof SUN) => {
    compiledOrSwapped(device, programs.swapped(key, false), gate, CAUSE.blendPipelines)
    return { held: pipelinesCompiling(device), drawnWith: programs.drawnWith(key, false) }
  }
  /** What a draw of the layers reads (`litBlendPipelines`): the pass's programs, their items' lobes, the frame gate. */
  const rt = {
    vis: {
      blendPipelines: {
        lit: (key: typeof SUN, lobed: boolean) => programs.drawnWith(key, lobed),
        litSwapped: (key: typeof SUN, lobed: boolean) => programs.swapped(key, lobed),
      },
    },
    blendState: { lobed: false },
    run: { gate },
  } as unknown as WebgpuPagesRuntime
  return { device, programs, open, told, said, tick, rt }
}

test('a shadowed lamp added in motion after the first image: an image at every tick, lit by the program in place until the lamp’s lands, by it from the landing’s image on', async () => {
  const layers = await translucentLayers()
  noteFirstImage(layers.device)
  const before = layers.tick(SUN).drawnWith
  for (let frame = 0; frame < 3; frame++)
    assert.deepEqual(
      layers.tick(LAMP),
      { held: false, drawnWith: before },
      `tick ${frame}: drawn, with the program in place`,
    )
  assert.deepEqual(layers.told, [], 'nothing landed: nothing told')
  layers.open()
  await settled()
  assert.deepEqual(layers.told, [CAUSE.blendPipelines], 'the landing draws the view again, once')
  const lamp = layers.tick(LAMP)
  assert.equal(lamp.held, false)
  assert.notEqual(lamp.drawnWith, before, 'from the landing’s image on: the lamp’s program')
  assert.equal(lamp.drawnWith, layers.programs.pick(LAMP, false), 'the one that serves its key')
  layers.tick(LAMP)
  assert.deepEqual(layers.told, [CAUSE.blendPipelines], 'landed: nothing more told')
})

test('a key the frame’s entry did not ask — a capture made since it — is swapped in by the draw: its landing draws the view again, once, and the view rests after', async () => {
  const layers = await translucentLayers()
  noteFirstImage(layers.device)
  const draw = (key: typeof SUN) => litBlendPipelines(layers.rt, layers.device, key)
  const before = draw(SUN)
  assert.equal(draw(LAMP), before, 'drawn with the program in place')
  assert.equal(pipelinesCompiling(layers.device), false, 'no frame held')
  layers.open()
  await settled()
  assert.deepEqual(layers.told, [CAUSE.blendPipelines], 'the landing draws the view again, once')
  const lamp = draw(LAMP)
  assert.notEqual(lamp, before, 'from the landing’s image on: the program of the draw’s key')
  assert.equal(lamp, layers.programs.pick(LAMP, false))
  draw(LAMP)
  assert.deepEqual(layers.told, [CAUSE.blendPipelines], 'landed: the view rests')
})

test('before the session’s first image, the frames wait for the program the lights’ key asks', async () => {
  const layers = await translucentLayers()
  assert.equal(layers.tick(LAMP).held, true, 'known ahead, made ahead: the first image waits')
  layers.open()
  await settled()
  assert.equal(layers.tick(LAMP).held, false)
})

test('a program the device refuses is said once and wakes nothing; the layers keep the program in place until its stand-in lands', async () => {
  // The lamp's key leaves out no code but the lobes': a twin's key, whose refusal once the pass is made was said nowhere.
  const lampLabel = `LIT${variantLabel({ ...LAMP, contactless: true })}`
  // Its stand-in, the program with every code path, compiles once the test says.
  let standInOpen = () => {}
  const standInOpened = new Promise<void>((done) => (standInOpen = done))
  const layers = await translucentLayers(
    (label) => label === lampLabel,
    (label) => (label === lampLabel ? undefined : standInOpened),
  )
  noteFirstImage(layers.device)
  const before = layers.tick(SUN).drawnWith
  assert.equal(layers.tick(LAMP).drawnWith, before)
  layers.open()
  await settled()
  assert.equal(layers.said.length, 1, 'the refusal said once')
  assert.deepEqual(layers.told, [], 'a refusal wakes nothing')
  // The next frames: drawn with the program in place, its stand-in (every code path) swapped in.
  assert.deepEqual(layers.tick(LAMP), { held: false, drawnWith: before })
  assert.deepEqual(layers.tick(LAMP), { held: false, drawnWith: before })
  assert.deepEqual(layers.told, [])
  standInOpen()
  await settled()
  assert.deepEqual(
    layers.told,
    [CAUSE.blendPipelines],
    'its stand-in’s landing draws the view again',
  )
  const standIn = layers.tick(LAMP).drawnWith
  assert.notEqual(standIn, before, 'lit by the stand-in, every code path')
  assert.equal(layers.said.length, 1)
})

test('a twin refused while the pass is made, the program with every code path lighting in its place, is said once', async () => {
  const said: unknown[] = []
  const lampLabel = `LIT${variantLabel({ ...LAMP, contactless: true })}`
  const programs = await createForwardVariants(
    async (key) => {
      const label = `LIT${variantLabel(key)}`
      if (label === lampLabel) throw new Error(`${label} refused`)
      return label
    },
    { precompile: true, key: LAMP, onFailure: (error) => void said.push(error) },
  )
  assert.equal(said.length, 1, 'said once, by the one voice of the pass’s refusals')
  const lit = programs.pick(LAMP, false)
  assert.ok(lit && lit !== lampLabel, 'the program with every code path lights in its place')
})
