// A view let go gives back the translucent object shadows' table its blends read
// (`disposeViewPasses`, `releaseObjectShadowRead`): a disposed persistent view holds none of it. A
// parked view keeps it — its return draws its blends from it — and gives back only the shadows'
// share of it (`releaseShadowsView`, as the pass slots' row hands it the park).
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { disposeViewPasses } from '../../frame/backend/state/viewSwitch.ts'
import { releaseShadowsView } from '../../modules/shadows/kit.fixture.ts'
import { publishObjectShadowRead } from './objectShadowSelf.ts'
import { adopt, input, setup } from './objectShadowPublish.fixture.ts'

installGpuGlobals()

/** A view whose blends read the table of a subject's records, published: its share of the GPU
 *  group, its device, and whether each texture and buffer the table made was destroyed. */
async function publishedView() {
  const s = setup('texture', 1)
  const { device } = s
  const made: { destroyed: boolean }[] = []
  const counted = device as unknown as Record<
    'createTexture' | 'createBuffer',
    (d: never) => { destroy(): void }
  >
  for (const kind of ['createTexture', 'createBuffer'] as const) {
    const make = counted[kind].bind(device)
    counted[kind] = (descriptor: never) => {
      const record = Object.assign(make(descriptor), { destroyed: false })
      record.destroy = () => void (record.destroyed = true)
      made.push(record)
      return record
    }
  }
  const items = input(1, (i) => i)
  items.casting.fill(1)
  await adopt(s, items)
  assert.ok(publishObjectShadowRead(s.rt, device, s.encoder, s.frame, items))
  const gpu = (s.rt as unknown as { gpu: { viewKey?: object } }).gpu
  return { gpu, device, made }
}

/** How many of `made` stand, once what was retired is destroyed. */
const standing = (device: GPUDevice, made: readonly { destroyed: boolean }[]) => {
  destroyRetired(device)
  return made.filter((resource) => !resource.destroyed).length
}

test('a disposed view holds none of the table its blends read', async () => {
  const { gpu, device, made } = await publishedView()
  assert.ok(standing(device, made) > 0, 'the table stands while the view draws')
  disposeViewPasses(gpu as never, device)
  assert.equal(standing(device, made), 0)
})

test('a parked view keeps the table its return draws its blends from', async () => {
  const { gpu, device, made } = await publishedView()
  const held = standing(device, made)
  releaseShadowsView(gpu)
  assert.equal(standing(device, made), held)
})
