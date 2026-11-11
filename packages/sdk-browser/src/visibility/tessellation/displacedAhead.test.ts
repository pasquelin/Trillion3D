// The displaced pipelines of every class a displaced surface of the scene draws under are started
// ahead (`startDisplacedClasses`), whichever rows are resident: the row a move streams in finds its own
// made, and no frame waits for them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startDisplacedClasses } from './prismFrame.ts'

test('the displaced classes of the scene’s displaced surfaces are started ahead where the view tessellates, never asked', () => {
  const started: number[] = [],
    asked: number[] = []
  const rt = {
    vis: {
      shadeClasses: {
        displaced: (key: number) => ({
          start: () => void started.push(key),
          ask: () => void asked.push(key),
        }),
      },
      shadeCensus: { displaced: new Set([4, 9]) },
      materialTable: { displaced: { count: 0 } },
    },
    context: { tessellation: true },
  } as unknown as Parameters<typeof startDisplacedClasses>[0]
  startDisplacedClasses(rt)
  assert.deepEqual(started, [], 'a view that tessellates nothing: none')
  rt.vis.materialTable.displaced.count = 1
  startDisplacedClasses(rt)
  assert.deepEqual([started, asked], [[4, 9], []], 'every displaced class of the census, started')
})
