// The displaced pipelines of every class a displaced surface of the scene draws under are started
// ahead (`startDisplacedClasses`), whichever rows are resident: the row a move streams in finds its own
// made, and no frame waits for them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startDisplacedClasses } from './prismFrame.ts'
import { loadDisplacementCode } from '../../modules/displacement/kit.fixture.ts'

// The displacement's code loaded, as its family loads it: it lends the renderer the tessellation,
// which the image draws from then on (`tessellationArrived`).
await loadDisplacementCode()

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

test('the displaced classes are started once a revision of the census and a class set: an entry that finds neither moved walks none', () => {
  let started = 0
  const set = () => ({ displaced: () => ({ start: () => void started++ }) })
  const census = { displaced: new Set([4, 9]), revision: 0 }
  const rt = {
    vis: { shadeClasses: set(), shadeCensus: census, materialTable: { displaced: { count: 1 } } },
    context: { tessellation: true },
  } as unknown as Parameters<typeof startDisplacedClasses>[0]
  startDisplacedClasses(rt)
  startDisplacedClasses(rt)
  assert.equal(started, 2, 'its two classes, once')
  census.revision++
  startDisplacedClasses(rt)
  assert.equal(started, 4, 'the census taken again: started again')
  rt.vis.shadeClasses = set() as never
  startDisplacedClasses(rt)
  assert.equal(started, 6, 'a set replaced: started on it')
})
