// The sky module's parts handed to a session: once to each session, again only for other parts. The
// lights written — a lamp's colour, the sun turned — hand nothing again: the session's air, clouds
// and sky light capture read the lights themselves, so the sky's parts are not made anew.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorldSky } from './skyWrite.ts'
import { NO_SKY, type WorldSky } from './worldModules.ts'
import type { ResolvedSky } from '../../../../sdk-core/src/modules/sky/descriptor.ts'

test('the sky is handed to a session once, again for other parts or another session; a light written hands nothing', () => {
  const handed: [string, ResolvedSky | undefined][] = []
  const sessionOf = (name: string) => ({
    applySky: (sky: ResolvedSky | undefined) => void handed.push([name, sky]),
  })
  const first = sessionOf('first'),
    second = sessionOf('second')
  let world: WorldSky = NO_SKY
  const sky = createWorldSky(() => world)
  sky.write(first)
  assert.deepEqual(handed, [['first', undefined]], 'a new session is told the module is off')
  // The lights written again (a lamp's colour, the sun turned): the World writes them, then this.
  sky.write(first)
  assert.equal(handed.length, 1, 'a light written: the sky handed nothing')
  const resolved = {} as ResolvedSky
  world = { resolved, lights: [] }
  sky.write(first)
  sky.write(first)
  assert.deepEqual(handed.at(-1), ['first', resolved], 'other parts: handed once')
  assert.equal(handed.length, 2)
  sky.write(second)
  assert.deepEqual(handed.at(-1), ['second', resolved], 'another session: handed to it')
  assert.equal(handed.length, 3)
})
