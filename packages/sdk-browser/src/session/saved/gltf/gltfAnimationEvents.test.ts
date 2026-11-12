// A clip's events as the glTF export writes them (`animations.ts`'s `eventsOf`), against the table
// the compiler's test reads too (tests/fixtures/clip-events/inputs.json): each entry the compiler
// leaves out told (`animation-event`) and never written, the others written in the clip's order as
// the compiler reads them back — one past the clip's end as it stands, which the compiler moves —;
// the events of a clip written with no length, which plays no clock, told once and never written,
// as the compiler leaves the list.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Scene } from '../../world/scene.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/family.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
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

test('the events of a clip written with no length are told once and never written', async () => {
  const scene = new Scene(),
    hip = object.group()
  hip.name = 'hip'
  scene.add(hip)
  const events = [{ name: 'land', time: 0 }],
    pose = animation.vectorTrack('hip.position', [0], [0, 1, 0]),
    walk = animation.vectorTrack('hip.position', [0, 0.5], [0, 0, 0, 1, 0, 0])
  // A duration of 0: of no track, of a pose at 0 alone, and of a track to 0.5 s, its length.
  const clips = [
    animation.clip('still', 0, [], { events }),
    animation.clip('pose', 0, [pose], { events }),
    animation.clip('walk', 0, [walk], { events }),
  ]
  const { glb, skipped } = await scene.exportGlb(undefined, { animations: clips })
  const { json } = readGlb(glb)
  assert.deepEqual(told(skipped), [
    ['still', 'animation-event', 'events'],
    ['pose', 'animation-event', 'events'],
  ])
  const extras = json.animations!.map((written) => written.extras)
  assert.deepEqual(extras, [undefined, undefined, { events }])
})
