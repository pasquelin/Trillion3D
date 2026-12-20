// The root boxes pass derives a root's world box from the local box the host sends (`sendLocals`):
// a sprite's goes up as the box its quad turns in, axis by axis (`spriteTurnBox`), the box the
// transparent list and the depth test of the roots then read; and again when its turn moved
// (`noteRootLocal`), at the next send. Any other root's goes up as it is.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { packDoubles } from '../../../../math/src/float/splitDouble.ts'
import { MARK_BITS } from '../../visibility/shader/castingMark.ts'
import { noteRootLocal, sendRootWorlds } from './rootWorlds.ts'
import { ROOT_LOCAL_WORDS } from './rootWorldSends.ts'

/** A root at a world scaled by `sx`, `sy`, `sz`, its local box the cube of 0.5. */
const root = (mark: number, sx: number, sy: number, sz: number) => ({
  mark,
  world: { elements: Float64Array.of(sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1) },
  localBox: Float64Array.of(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5),
  worldBox: new Float64Array(6),
})

/** The words root `rank`'s local box `box` is sent as. */
function sent(box: number[]) {
  const words = new Uint32Array(ROOT_LOCAL_WORDS)
  packDoubles(words, 0, box, 0, 6)
  words[ROOT_LOCAL_WORDS - 2] = 1
  return Array.from(words)
}

test("a sprite's local box goes up as its quad turns in, and again when its turn moved", () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const sprite = root(MARK_BITS.sprite, 10, 10, 1),
    plain = root(0, 10, 10, 1)
  const rt = { layout: { selectionRoots: [sprite, plain] } } as never as Parameters<
    typeof sendRootWorlds
  >[0]
  sendRootWorlds(rt, device)
  const locals = () =>
    new Uint32Array((rt.rootWorlds!.locals as unknown as { data: Uint8Array }).data.buffer)
  const of = (rank: number) =>
    Array.from(locals().subarray(rank * ROOT_LOCAL_WORDS, (rank + 1) * ROOT_LOCAL_WORDS))
  assert.deepEqual(of(0), sent([-0.5, -0.5, -5, 0.5, 0.5, 5]), 'the sprite: 5 across its plane')
  assert.deepEqual(of(1), sent([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), 'any other root: its own box')
  // Unstretched: its turn moved, its box goes up again at the next send.
  sprite.world.elements.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  noteRootLocal(rt, 0)
  sendRootWorlds(rt, device)
  assert.deepEqual(of(0), sent([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), 'its cube holds it now')
})
