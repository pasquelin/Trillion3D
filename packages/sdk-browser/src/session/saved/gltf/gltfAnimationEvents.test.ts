// A clip's events as the glTF export writes them (`animations.ts`'s `eventsOf`), against the table
// the compiler's test reads too (tests/fixtures/clip-events/inputs.json): each entry the compiler
// leaves out told (`animation-event`) and never written, the others written in the clip's order as
// the compiler reads them back — one past the clip's end as it stands, which the compiler moves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Scene } from '../../world/scene.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/family.ts'
import type { ClipEvent } from '../../../../../sdk-core/src/world/animation/clip.ts'
import { readGlb, told } from './glb.fixture.ts'

/** The table both sides read: the clip's length, each entry with why the compiler leaves it out
 *  (`told`), and what the export writes. */
type Table = {
  length: number
  inputs: { event: unknown; told?: string }[]
  written: ClipEvent[]
}

test('each entry of the shared table is written or told as the compiler reads it', async () => {
  const path = '../../../../../../tests/fixtures/clip-events/inputs.json'
  const table = JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8')) as Table
  // A time JSON cannot hold, the export's alone: refused as the compiler refuses no number.
  const never = { event: { name: 'never', time: NaN }, told: 'has no time of 0 s or more' }
  const inputs = [...table.inputs, never],
    events = inputs.map(({ event }) => event as ClipEvent)
  const clip = animation.clip('events', table.length, [], { events })
  const { glb, skipped } = await new Scene().exportGlb(undefined, { animations: [clip] })
  const { json } = readGlb(glb)
  const refused = inputs.flatMap(({ told: why }, at) =>
    why ? [['events', 'animation-event', `events[${at}]`]] : [],
  )
  assert.deepEqual(told(skipped), refused)
  assert.deepEqual(json.animations![0].extras, { events: table.written })
})
