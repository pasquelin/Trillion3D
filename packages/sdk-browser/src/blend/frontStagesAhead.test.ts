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
  const rt = {
    gpu: { reflection: { front: { wanted: true }, settings: () => ({ frontLayer: true }) } },
    vis: { blendPipelines: { front: setOf, water: undefined as object | undefined } },
    blendState: { blendGpu: [] as object[], frontLit: false, frontOutputs: 1, waterItems: [] },
    context: {},
  } as unknown as Parameters<typeof startFrontStages>[0]
  startFrontStages(rt)
  assert.equal(sets.size, 0, 'a scene without a transparent: none')
  rt.blendState.blendGpu.push({} as never)
  startFrontStages(rt)
  assert.deepEqual([...sets], [['1', { started: 1, asked: 0 }]], 'its stage started, not asked')
  rt.vis.blendPipelines!.water = { exclusion: true } as never
  startFrontStages(rt)
  assert.deepEqual(sets.get('1 cut'), { started: 1, asked: 0 }, 'the water’s cut set too')
})
