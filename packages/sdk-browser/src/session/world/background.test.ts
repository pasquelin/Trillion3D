import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color } from '../../../../sdk-core/src/world/math/color.ts'
import { listen } from '../../../../sdk-core/src/world/observed.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { createFrameGateCore } from '../../frame/gate/gateCore.ts'
import { setWebgpuClearColor } from '../../frame/io/clearColor.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createExplorerSceneApi } from '../../api/sceneApi.ts'
import type { Engine } from '../engine/types.ts'
import type { MeasuredWorld } from '../explorer.ts'
import { createWorldBackground } from './background.ts'
import { createWorldLink } from './link.ts'
import { Scene } from './scene.ts'

const noLoad = () => Promise.reject(new Error('no model in this test'))

/** A world's scene wired as the runtime wires it, its session a recorder of clear colours. */
function wiredScene() {
  const scene = new Scene(noLoad)
  const background = createWorldBackground(scene)
  const calls = { invalidate: 0, schedule: 0 }
  scene._link = createWorldLink({
    contents: {} as never,
    lights: {} as never,
    invalidate: () => calls.invalidate++,
    relight: () => {},
    repicture: () => {},
    schedule: () => calls.schedule++,
    sky: () => {},
    notices: { say() {} },
  })
  const written: (number | undefined)[] = []
  const session = {
    setClearColor: (hex?: number) => void written.push(hex),
  } as unknown as MeasuredWorld
  return { scene, background, calls, written, session }
}

test('a background changed after the first frame is the next frame clear colour, in place', () => {
  const { scene, background, calls, written, session } = wiredScene()
  scene.background = new Color(0x223344)
  background.write(session) // first frame
  scene.background = new Color(0xffcc88)
  // No change of structure: nothing resolved, the session kept, one frame asked.
  assert.equal(calls.schedule, 0)
  assert.equal(calls.invalidate, 2)
  background.write(session)
  assert.deepEqual(written, [0x223344, 0xffcc88])
  // A frame where it did not change writes nothing, nor does the same colour set again.
  background.write(session)
  scene.background = new Color(0xffcc88)
  background.write(session)
  assert.equal(written.length, 2)
})

test('a colour written in place is taken too, and a replaced one no longer speaks', () => {
  const { scene, background, written, session } = wiredScene()
  const sky = new Color(0x000000)
  scene.background = sky
  background.write(session)
  sky.setHex(0x3366ff)
  background.write(session)
  scene.background = null
  background.write(session)
  sky.setHex(0xffffff)
  background.write(session)
  assert.deepEqual(written, [0x000000, 0x3366ff, undefined])
})

test('a colour another owner hears keeps its owner when the background lets it go', () => {
  const { scene, calls } = wiredScene()
  const shared = new Color(0x000000)
  let heard = 0
  listen(shared, () => heard++) // a light or a material holding the same colour
  scene.background = shared
  scene.background = shared // the same colour set twice is chained once
  const asked = calls.invalidate
  shared.setHex(0x112233)
  assert.deepEqual([calls.invalidate, heard], [asked + 1, 1])
  scene.background = null // one frame asked for the default
  shared.setHex(0x445566)
  assert.deepEqual([calls.invalidate, heard], [asked + 2, 2])
})

// A value that says it is a colour and cannot give its hex, and a picture: each refused by name,
// the background left as it was.
for (const [name, value] of [
  ['a value that says it is a colour and cannot give its hex is refused', { isColor: true }],
  ['a picture background is refused by name', new Texture(null)],
] as const)
  test(name, () => {
    const scene = new Scene(noLoad)
    assert.throws(
      () => (scene.background = value as never),
      (error: { code?: string }) => error.code === 'UNSUPPORTED_SCENE_UPDATE',
    )
    assert.equal(scene.background, null)
  })

test('the session writes the engine, the default colour for none', () => {
  const taken: number[] = []
  const engine = { setClearColor: (hex: number) => taken.push(hex) } as unknown as Engine
  const api = createExplorerSceneApi({ check: () => {}, engine } as never)
  api.setClearColor(0x102030)
  api.setClearColor()
  assert.deepEqual(taken, [0x102030, 0x171d28])
})

test('WebGPU: the passes read the new colour, the frame is not held on the old one', () => {
  const gate = createFrameGateCore(1)
  const rt = { run: { clearColor: 0, gate } } as unknown as WebgpuPagesRuntime
  const { scene: moved, resources } = gate.revisions
  setWebgpuClearColor(rt, 0xffffff)
  assert.equal(rt.run.clearColor, 0xffffff)
  // The held frame is broken, and nothing is walked again: the scene revision stays.
  assert.equal(gate.revisions.scene, moved)
  assert.notEqual(gate.revisions.resources, resources)
})

test('WebGPU: the colour held written again breaks nothing; another breaks the held frame', () => {
  const gate = createFrameGateCore(1)
  const rt = { run: { clearColor: 0x171d28, gate } } as unknown as WebgpuPagesRuntime
  const { resources } = gate.revisions
  setWebgpuClearColor(rt, 0x171d28)
  assert.equal(gate.revisions.resources, resources, 'the colour held: the frame stays held')
  setWebgpuClearColor(rt, 0x102030)
  assert.notEqual(gate.revisions.resources, resources, 'another colour: drawn again')
})
