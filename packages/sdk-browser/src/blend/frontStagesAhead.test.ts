// The front stages the scene's transparents reach are started ahead (`startFrontStages`), the water's
// cut set too where the programs cut its surface, never asked: no frame waits for them, and the image
// a transparent first comes into view in finds them made.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFrontStages } from './frontPass.ts'

test('the front stages are started ahead where the scene holds a transparent, the water’s cut set too, never asked', () => {
  const sets = new Map<string, { started: number; asked: number }>()
  const setOf = (outputs: number, cut = false) => {
    const key = `${outputs}${cut ? ' cut' : ''}`
    if (!sets.has(key)) sets.set(key, { started: 0, asked: 0 })
    const counts = sets.get(key)!
    return { start: () => void counts.started++, ask: () => void counts.asked++ }
  }
  // The stand-ins the test changes, held as plain values: the runtime's types read `water` as
  // read-only and a transparent as a whole item, of which the stage reads only the count.
  const blendPipelines = { front: setOf, water: undefined as { exclusion: boolean } | undefined },
    blendGpu: object[] = []
  const rt = {
    gpu: { reflection: { front: { wanted: true }, settings: () => ({ frontLayer: true }) } },
    vis: { blendPipelines },
    blendState: { blendGpu, frontLit: false, frontOutputs: 1, waterItems: [] },
    context: {},
  } as unknown as Parameters<typeof startFrontStages>[0]
  startFrontStages(rt)
  assert.equal(sets.size, 0, 'a scene without a transparent: none')
  blendGpu.push({})
  startFrontStages(rt)
  assert.deepEqual([...sets], [['1', { started: 1, asked: 0 }]], 'its stage started, not asked')
  blendPipelines.water = { exclusion: true }
  startFrontStages(rt)
  assert.deepEqual(sets.get('1 cut'), { started: 1, asked: 0 }, 'the water’s cut set too')
})
