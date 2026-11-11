// #1576: a new display size whose pools' funding is late or refused is drawn in the targets in place under the engine's own loop
// and within the drift, never held; a loop the page leads, or a size past the drift, has it drawn at its size, never kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { COLOR, framesUntil, poolsMovedOnGrowth, resized } from './targetGrant.fixture.ts'

// The engine's own loop draws the exact size once the targets land: the frames meanwhile are drawn in those in place.
test('a new size whose funding moves the pools is drawn in the targets in place until they moved, never held (#1576)', async () => {
  const { grown, admitGpuMemory } = poolsMovedOnGrowth()
  const s = await resized(() => {}, COLOR, { admitGpuMemory, ownLoop: true })
  try {
    grown.is = true
    const seen = await framesUntil(s, 48)
    assert.deepEqual(seen[0], { verdict: 'drawn', widths: [32] }, 'drawn in those in place')
    assert.ok(seen.length > 1, 'nothing made before the pools moved')
    assert.ok(
      seen.every(({ verdict }) => verdict === 'drawn'),
      `no frame held: ${seen.map(({ verdict }) => verdict)}`,
    )
    assert.deepEqual(seen.at(-1)!.widths, [48], 'then drawn at the new size')
  } finally {
    s.dispose()
  }
})

test('a funding refused while the targets in place hold keeps them: said, never held, never released (#1576)', async () => {
  const { grown, admitGpuMemory } = poolsMovedOnGrowth()
  const s = await resized(() => {}, COLOR, {
    admitGpuMemory: (active) => {
      if (grown.is) throw new Error('GPU_BUDGET_EXCEEDED: the frame targets')
      return admitGpuMemory(active)
    },
    ownLoop: true,
  })
  try {
    grown.is = true
    const seen: unknown[] = []
    for (let k = 0; k < 4; k++) {
      s.backend.render(s.cam)
      seen.push(s.backend.metrics().frameVerdict)
      await s.backend.pendingFrame()
    }
    assert.deepEqual(seen, ['drawn', 'drawn', 'drawn', 'drawn'], 'no frame held')
    assert.deepEqual(s.widths(COLOR), [32], 'those in place stay')
    const [refused] = s.said('frame-targets-refused')
    assert.deepEqual([refused?.context.width, refused?.context.height], [48, 48], 'said')
    assert.equal(s.said('frame-targets-refused').length, 1, 'asked again after its wait alone')
  } finally {
    s.dispose()
  }
})

// Past the drift the targets in place would show their resolution (`drawnAtAnotherSize`): the new size is drawn, never kept.
test("a resize past the drift is drawn at its size, never in the targets of the old one, even under the engine's own loop (#1576)", async () => {
  const { grown, admitGpuMemory } = poolsMovedOnGrowth()
  const s = await resized(() => {}, COLOR, { admitGpuMemory, ownLoop: true }, 96)
  try {
    grown.is = true
    const seen = await framesUntil(s, 96)
    const drawn = seen.filter(({ verdict }) => verdict === 'drawn')
    assert.ok(drawn.length > 0, 'drawn once made')
    assert.ok(
      drawn.every(({ widths }) => widths.length === 1 && widths[0] === 96),
      `drawn at the new size alone: ${JSON.stringify(seen)}`,
    )
  } finally {
    s.dispose()
  }
})

// A loop the page leads may stop on any image: one drawn at the old size, stretched, would stay. The new size is drawn, never kept.
test('a resize under a loop the page leads is drawn at its size, never in the targets of the old one (#1576)', async () => {
  const { grown, admitGpuMemory } = poolsMovedOnGrowth()
  const s = await resized(() => {}, COLOR, { admitGpuMemory })
  try {
    grown.is = true
    const seen = await framesUntil(s, 48)
    const drawn = seen.filter(({ verdict }) => verdict === 'drawn')
    assert.ok(drawn.length > 0, 'drawn once made')
    assert.ok(
      drawn.every(({ widths }) => widths.length === 1 && widths[0] === 48),
      `drawn at the new size alone: ${JSON.stringify(seen)}`,
    )
  } finally {
    s.dispose()
  }
})
