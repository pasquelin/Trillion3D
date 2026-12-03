// A working texture is asked for a tile and built a task after the frame: a picture that no longer fills the tile by then would land a blank or a crop as resident.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScratches } from './scratchBuilds.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

test('a working texture asked is not built for a picture that no longer fills its tiles', async () => {
  installGpuGlobals()
  const { device } = fakeDevice(BACKEND)
  let built = 0
  const failures: string[] = []
  const build = () => {
    built++
    throw new Error('stop here: only whether it was built counts')
  }
  const scratches = createScratches(device, build as never, (phase) => failures.push(phase))
  const image = { width: 4, height: 4 }
  const atlas = {
    textures: [{ layout: { width: 4, height: 4 }, source: { kind: 'host', map: { image } } }],
  }
  scratches.ask(1, 1, atlas as never, 0)
  image.width = 8
  await new Promise((settle) => setTimeout(settle, 5))
  assert.equal(built, 0, 'its size moved after the ask')
  assert.deepEqual(failures, [])
  image.width = 4
  scratches.ask(1, 2, atlas as never, 0)
  await new Promise((settle) => setTimeout(settle, 5))
  assert.equal(built, 1, 'let go, it is asked again and built')
})
