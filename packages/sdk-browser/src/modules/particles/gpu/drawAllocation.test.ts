// An image's draw allocates nothing (#1286): whatever its pools — several ordered by their
// priority, order hint and emitter order, fractions, merged far to near; a sorted one and a ribbon
// from their lists; a local-space one, its axes and the view's clip plane turned into its frame;
// one drawn as a mesh; a flipbook —, routed through the display layers with the tone table's
// words, or drawn in the holdout's slot; two worlds in turn; an image of far fewer pools than the
// last, then as many (`allocation.fixture.ts`; the steps, `stepAllocation.test.ts`). Each case
// first plays a company of pools of every kind drawn in every view; a whole draw on the fake device
// shows its own branch taken, before its draws are measured — their writes and commands dropped —
// and after.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leastHeapGrowth } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { ParticleEmitterSpec } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { DRAW, DRAW_FLOATS, DRAW_SLOTS } from '../drawWords.ts'
import { headAt } from './arena.ts'
import type { ParticleView } from './webgpuParticleDraw.ts'
import { busy, lastDrawCommands, world, type World } from '../batched/batchedWorld.fixture.ts'
import {
  drawView,
  KINDS,
  LAYERS,
  landed,
  near,
  playCompany,
  stubbed,
  TARGET,
} from './allocation.fixture.ts'

/** A whole draw of a case on the fake device (`look`). */
type Look = ReturnType<typeof look>

/** One draw of `made`'s pools on the fake device in the view `more` makes: each draw's offset and
 *  the label of the buffer its arguments are read from, the slot its words are bound at, whether
 *  the display layers' mask was bound, and its first draw's words as floats and as unsigned
 *  integers. */
function look(made: World, more?: Partial<ParticleView>) {
  const { gpu, particles, pools } = made
  particles.draw(pools, drawView(gpu.device.createCommandEncoder(), more))
  const commands = lastDrawCommands(gpu)
  const read = (name: string) => commands.filter(([taken]) => taken === name).map(([, a]) => a)
  const groups = read('setBindGroup'),
    draws = read('drawIndirect')
  const [, first, [slot]] = groups.find(([at]) => at === 0) as [
    number,
    GPUBindGroupDescriptor,
    number[],
  ]
  const { buffer } = [...first.entries][0].resource as GPUBufferBinding
  const bytes = (buffer as unknown as { data: Uint8Array }).data.slice(slot, slot + DRAW_FLOATS * 4)
  return {
    offsets: draws.map(([, offset]) => offset as number),
    reads: draws.map(([from]) => (from as GPUBuffer).label),
    slot,
    masked: groups.some(([at, group]) => at === 1 && group === LAYERS.maskGroup),
    floats: new Float32Array(bytes.buffer),
    uints: new Uint32Array(bytes.buffer),
  }
}

/** Pools whose order to be drawn in is set, each key a fraction — a number of no small integer's
 *  kind: the farthest last by its priority; the other two as far from the eye, the later by its
 *  order hint (its emitter order sorted first). */
const ORDERED = [
  busy(31, { sortPriority: 0.5, origin: [0, 0, -5] }),
  busy(32, { sortOrderHint: 0.5, origin: [0, 0, -3] }),
  busy(33, { emitterOrder: 0.5, origin: [1.5, 0, -3] }),
]
const LISTED = ({ reads }: Look) => reads[0].endsWith(' sorted')

/** Each case's pools, the view's own (`more`), the pools it draws, and what proves a whole draw of
 *  it takes its branch. */
const CASES: {
  name: string
  specs: ParticleEmitterSpec[]
  more?: Partial<ParticleView>
  drawn: number
  took: (seen: Look) => boolean
}[] = [
  {
    name: 'pools ordered by priority, order hint and emitter order, far to near',
    specs: ORDERED,
    drawn: 3,
    // Members 2 and 1 of priority 0, as far, the order hint's 0 first; then member 0, of 0.5.
    took: ({ offsets }) => offsets.join() === [2, 1, 0].map(headAt).join(),
  },
  { name: 'a sorted pool, from its list', specs: [KINDS.sorted], drawn: 1, took: LISTED },
  { name: 'a ribbon, from its list', specs: [KINDS.ribbon], drawn: 1, took: LISTED },
  {
    name: 'a local-space pool, the view’s right and clip plane turned into its frame',
    specs: [KINDS.local],
    drawn: 1,
    // The right (0.8, 0, −0.6) and the plane's normal (0, 1, 0) turned back by a third of a round.
    took: ({ floats }) =>
      [0, -0.6, 0.8].every((x, c) => near(floats[DRAW.at.right + c], x)) &&
      [1, 0, 0].every((x, c) => near(floats[DRAW.words + c], x)),
  },
  {
    name: 'a pool drawn as a mesh',
    specs: [KINDS.mesh],
    drawn: 1,
    took: ({ uints }) => uints[DRAW.at.capacity] === 64 && uints[DRAW.at.seed] === 7,
  },
  {
    name: 'a flipbook',
    specs: [KINDS.flipbook],
    drawn: 1,
    took: ({ floats }) => floats[DRAW.at.flip] === 2 && floats[DRAW.at.flip + 2] === 4,
  },
  {
    name: 'pools routed through the display layers',
    specs: [busy(34), KINDS.held],
    more: { filter: LAYERS },
    drawn: 2,
    took: ({ masked, floats }) => masked && floats[DRAW.at.bake] === 0.25,
  },
  {
    name: 'the holdout’s draw of a premultiplied pool',
    specs: [busy(35), KINDS.held],
    more: { holdout: TARGET },
    drawn: 1,
    took: ({ slot }) => slot === DRAW_SLOTS[1][0],
  },
]

for (const { name, specs, more, drawn, took } of CASES)
  test(`an image’s draw allocates nothing: ${name}`, async () => {
    await playCompany()
    const made = world(specs, false)
    await landed(made)
    const seen = look(made, more)
    assert.equal(seen.offsets.length, drawn, 'each pool that draws drawn')
    assert.ok(took(seen), 'the draw takes its branch')
    const image = stubbed(made, undefined, more)
    image.step()
    assert.equal(image.draw(), drawn, 'the pools draw')
    const least = leastHeapGrowth(image.draw)
    assert.ok(least < 50_000, `${least} bytes over ten thousand draws`)
    // The measured draws took the branch too: one more, whole.
    image.restore()
    assert.ok(took(look(made, more)), 'after the measured draws, the branch still taken')
  })

test('two worlds’ draws in turn allocate nothing', async () => {
  const worlds = [world([busy(36)], false), world([KINDS.mesh], false)]
  for (const made of worlds) await landed(made)
  const [a, b] = worlds.map((made) => stubbed(made))
  assert.deepEqual([a.draw(), b.draw()], [1, 1], 'each draws its pool')
  const least = leastHeapGrowth(() => (a.draw(), b.draw()))
  assert.ok(least < 50_000, `${least} bytes over ten thousand draws of each`)
})

test('an image that draws far fewer pools than the last, then as many again, allocates nothing', async () => {
  // 24 pools, then 4 of them, image after image: the order's list keeps its room for 24.
  const made = world(
    Array.from({ length: 24 }, (_, i) => busy(40 + i)),
    false,
  )
  await landed(made)
  const image = stubbed(made),
    few = made.pools.slice(0, 4),
    view = drawView(image.encoder)
  const fewer = () => made.particles.draw(few, view)
  assert.deepEqual([image.draw(), fewer()], [24, 4], 'each image draws its pools')
  const least = leastHeapGrowth(() => (image.draw(), fewer()), 1_000, 5_000)
  assert.ok(least < 50_000, `${least} bytes over a thousand images of each`)
  image.restore()
})
