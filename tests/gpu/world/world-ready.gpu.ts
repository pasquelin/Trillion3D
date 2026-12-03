// A world captured the moment something changes waits for what it will draw (`worldReadyPage.ts`):
// a world whose scene holds nothing opens its session and draws its background, a frame of its own
// included; a box added before the opening, a box joining a world opened on nothing and a sphere
// joining beside a box are each in the capture, never the background alone.
//
//   node bench/dawn/proofs.ts tests/gpu/world/world-ready.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { SIZE, type Captured } from './worldReadyPage.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

type Images = Record<'empty' | 'boxed' | 'joined' | 'beside', Captured>

/** The pixel at `x`, `y` of an image of `SIZE`, its three colour channels. */
const at = ({ body }: Captured, x: number, y: number) => [
  ...body.subarray((y * SIZE.width + x) * 4, (y * SIZE.width + x) * 4 + 3),
]
/** The largest channel gap between two pixels. */
const apart = (a: number[], b: number[]) => maxOf(a.map((value, c) => Math.abs(value - b[c]!)))
/** Where the box lies, in the middle, and the sphere, to its right. */
const BOX = [SIZE.width >> 1, SIZE.height >> 1] as const,
  SPHERE = [48, SIZE.height >> 1] as const

test('a world captured as it changes shows what it holds, its background or what joined it', async () => {
  const page = resolve(import.meta.dirname, 'worldReadyPage.ts')
  const result = (await runPageProof(page, 'worldReady')) as PageProofResult & { images: Images }
  assertSoundProof(result)
  const { images } = result
  const ground = at(images.empty, 2, 2)
  console.log(
    JSON.stringify({
      ground,
      ...Object.fromEntries(
        Object.entries(images).map(([name, image]) => [
          name,
          [at(image, ...BOX), at(image, ...SPHERE)],
        ]),
      ),
    }),
  )
  assert.ok(maxOf(ground) > 40, `the background is drawn, not left black: ${ground}`)
  for (let y = 0; y < SIZE.height; y++)
    for (let x = 0; x < SIZE.width; x++)
      assert.ok(apart(at(images.empty, x, y), ground) <= 2, `an even background at ${x}, ${y}`)
  for (const [name, image] of Object.entries(images)) {
    assert.ok(image.framed, `${name}: a frame asked of the world is drawn`)
    assert.ok(apart(at(image, 2, 2), ground) <= 4, `${name}: the same background`)
  }
  for (const name of ['boxed', 'joined', 'beside'] as const)
    assert.ok(apart(at(images[name], ...BOX), ground) > 40, `${name}: the box is in the capture`)
  assert.ok(apart(at(images.beside, ...SPHERE), ground) > 40, 'the sphere joined beside the box')
  assert.ok(apart(at(images.boxed, ...SPHERE), ground) <= 4, 'where no sphere is, the background')
})
