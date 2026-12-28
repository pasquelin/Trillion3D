// The program a frame is lent while its own is not whole (`LitVariantTable.lending`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createLitVariants, litResolver } from './contractVariants.ts'
import { cutsIn } from './contractCuts.ts'

type Fake = { id: string; toonReady: boolean; toonRefused: boolean; askToon: () => void }

test('a closer toon program whose pipelines still compile never takes the place of a ready one', async () => {
  const made: Fake[] = []
  const toon = createLitVariants<Fake>(
    async () => {
      const own = { id: 'toon', toonReady: false, toonRefused: false, askToon() {} }
      made.push(own)
      return own
    },
    { twins: false },
  )
  const resolve = litResolver(toon, () => toon)
  const narrow = cutsIn({ narrow: true, rectless: true })
  const lent = () => resolve(false, true, narrow, undefined, false, false, true)
  await toon.ready(false, false, 0)
  made[0].toonReady = true
  assert.equal(lent().program, made[0], 'the wide program lights the frame')
  await toon.settle()
  assert.equal(made.length, 2, 'the frame’s own is compiled')
  assert.equal(lent().program, made[0], 'its toon pipelines are not: the wide one goes on')
  made[1].toonReady = true
  assert.equal(lent().program, made[1], 'then its own')
})
