// #1576: a new display size whose pools' funding is late or refused is drawn in the targets in place, never held, whatever loop
// leads the frames and however far the size went.
import test from 'node:test'
import assert from 'node:assert/strict'
import { COLOR, framesUntil, poolsMovedOnGrowth, resized } from './targetGrant.fixture.ts'

// The frames meanwhile are drawn in those in place at the box's shape, the old size's resolution, where a held frame would show the image
// before stretched: under the engine's own loop or one the page leads, within the drift or past it. The page is told a frame is owed
// (`displayOwed`) till the exact size is drawn.
for (const [how, to, ownLoop] of [
  ["under the engine's own loop", 48, true],
  ['past the drift', 96, true],
  ['under a loop the page leads', 48, false],
] as const)
  test(`a new size ${how} whose funding moves the pools is drawn in the targets in place until they moved, never held (#1576)`, async () => {
    const { grown, admitGpuMemory } = poolsMovedOnGrowth()
    const s = await resized(() => {}, COLOR, { admitGpuMemory, ownLoop }, to)
    try {
      grown.is = true
      const seen = await framesUntil(s, to)
      assert.deepEqual(
        seen[0],
        { verdict: 'drawn', widths: [32], still: false },
        'drawn in those in place, a frame owed',
      )
      assert.ok(seen.length > 1, 'nothing made before the pools moved')
      assert.ok(
        seen.every(({ verdict, still }) => verdict === 'drawn' && !still),
        `no frame held, none said still: ${JSON.stringify(seen)}`,
      )
      assert.deepEqual(seen.at(-1)!.widths, [to], 'then drawn at the new size')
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
