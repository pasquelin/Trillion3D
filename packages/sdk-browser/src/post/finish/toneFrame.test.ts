// The tone table is the session's one, baked again for each view whose grade it does not hold; a view
// that drew its image with its own grade holds it, whatever table another view of another grade
// (`Camera.postProcessSettings`) baked since, and is drawn again once its own grade or the display
// curve moves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeToneTable, toneMoving } from './toneFrame.ts'
import { commitSubmitted } from '../../gpu/core/frameRetire.ts'
import { settingsWritten, trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

type Grade = { whiteTemperature: number }

/** A runtime of one tone table, which counts its bakes, holds the grade and the curve it was last
 *  baked from, and bakes nothing while its program compiles (`compiling`). */
function toned() {
  let baked: unknown
  const table = { bakes: 0, compiling: false }
  const lut = {
    baked: true,
    moving: (values: Grade, rank: number) =>
      JSON.stringify([values, rank]) !== JSON.stringify(baked),
    encode: (_encoder: unknown, values: Grade, rank: number) => {
      if (!lut.moving(values, rank) || table.compiling) return false
      table.bakes++
      baked = structuredClone([values, rank])
      return true
    },
  }
  const rt = {
    gpu: { deferred: { toneLut: lut } },
    run: { diagnostic: 'beauty' },
    lights: { store: { unlit: false, environment: {} } },
    context: trackSettings({ whiteTemperature: 5000 }),
    views: { active: {} },
  } as unknown as WebgpuPagesRuntime
  return { rt, table }
}

/** An image of the drawn view, its table encoded, then submitted: what the encoder recorded is the
 *  view's (`commitOnSubmit`). */
function submitted(rt: WebgpuPagesRuntime) {
  const encoder = {} as GPUCommandEncoder
  encodeToneTable(rt, encoder)
  commitSubmitted(encoder)
}
/** A grade of the view's own, a session's context of `kelvins`. */
const graded = (kelvins: number) =>
  trackSettings({ whiteTemperature: kelvins }) as unknown as WebgpuPagesRuntime['context']

test('a view holds the image it graded, whatever table another view baked since', () => {
  const { rt, table } = toned()
  const main = rt.context,
    first = rt.views.active,
    second = {} as typeof first
  const other = graded(9000)
  submitted(rt)
  assert.equal(toneMoving(rt), false, 'the main view drew its grade')
  // Another view, its camera's grade over the world's, draws: the table is baked for it.
  Object.assign(rt, { context: other, views: { active: second } })
  assert.equal(toneMoving(rt), true, 'never drawn with its grade')
  submitted(rt)
  assert.equal(table.bakes, 2)
  Object.assign(rt, { context: main, views: { active: first } })
  assert.equal(toneMoving(rt), false, 'the main view’s image stands: held')
  // Its camera given another grade: another context, no setting of the session's written.
  rt.context = other
  assert.equal(toneMoving(rt), true, 'drawn again in its new grade')
  submitted(rt)
  assert.equal(table.bakes, 2, 'the table already holds it: none baked')
  assert.equal(toneMoving(rt), false, 'and drawn with it: held')
  rt.context = main
  ;(main as unknown as Record<string, number>).whiteTemperature = 6000
  settingsWritten(main)
  assert.equal(toneMoving(rt), true, 'its own grade moved: drawn again')
})

test('a view is drawn again once the display curve moves, and while its table compiles', () => {
  const { rt, table } = toned()
  submitted(rt)
  assert.equal(toneMoving(rt), false)
  Object.assign(rt.lights.store, { environment: { toneMapping: 'none' } })
  assert.equal(toneMoving(rt), true, 'another curve')
  table.compiling = true
  submitted(rt)
  assert.equal(toneMoving(rt), true, 'not baked yet: its image is not what it asks')
  table.compiling = false
  submitted(rt)
  assert.equal(toneMoving(rt), false)
})
