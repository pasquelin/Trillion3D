// The worlds a ghost proof opens of a chart (`ghostWorld.ts`), the part a world that draws nothing
// holds: each is dressed with the chart's isolation on (`ghostDress`, read here through `dressedOf`,
// as `openChart` dresses the worlds it draws), whatever its page shows — its `isolated` control is
// off there —, so that one history alone can leave a trail; a chart of every pass at once has none
// to turn. Mutants, each red: in `ghostWorld.ts`, `/^  isolates\.isolate\?\.\(true\)$/d`,
// `s/isolates\.isolate\?\.\(true\)/isolates.isolate?.(false)/`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { CHARTS } from '../../../bench/kit/charts/index.ts'
import { isGhost, type Chart } from '../../../bench/kit/charts/chart.ts'
import { dressedOf } from './ghostWorld.ts'

/** `chart`, each turn of its isolation (`Isolation.isolate`) told to `turned` as it is made. */
function watched(chart: Chart, turned: boolean[]): Chart {
  return {
    ...chart,
    dress(world, engine) {
      const dressed = chart.dress(world, engine)
      const isolates = isGhost(dressed) ? dressed.isolates : undefined
      const isolate = isolates?.isolate
      if (!isolates || !isolate) return dressed
      const told = (on: boolean) => {
        turned.push(on)
        isolate(on)
      }
      return { ...dressed, isolates: { ...isolates, isolate: told } }
    },
  }
}

test('a ghost proof dresses every world of a chart with its isolation on, whatever its page shows; a chart of every pass has none to turn', async () => {
  // Held by a ghost proof: its proof stands beside this file by the chart's id, whatever proof the
  // chart names itself (a colour bounce names the tint proof it owes).
  const held = CHARTS.filter(({ id }) => existsSync(new URL(`./${id}.gpu.ts`, import.meta.url)))
  assert.ok(held.length > 0, 'ghost proofs hold charts')
  for (const chart of held) {
    const turned: boolean[] = []
    const { isolates } = await dressedOf(watched(chart, turned))
    const every = isolates.history === 'every'
    assert.deepEqual(turned, every ? [] : [true], `${chart.id}: its isolation turned on, once`)
  }
})
