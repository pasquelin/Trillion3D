// A character's feet are drawn on the kinematic body that carries them (`carried`,
// `physicsCharacter.ts`) once a step has said which body that is. Before any, no body carries
// them: they are drawn where they are, never on the body of slot 0 the frame draws elsewhere.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { createPhysicsCharacter, type CharacterPort } from './physicsCharacter.ts'

test('feet no step has reported are drawn where they are, on no carrier', () => {
  const asked: number[] = []
  const port: CharacterPort = {
    send() {},
    hear: null,
    at: () => 0.5,
    gravity: () => -9.8,
    cast: () => {},
    self: 64,
    body: null,
    // Every slot a kinematic body drawn 100 m off along x.
    carrier: (slot, place, turn) => {
      asked.push(slot)
      place.set([100, 0, 0])
      turn.set([0, 0, 0, 1])
      return true
    },
  }
  const character = createPhysicsCharacter(port, { ...HUMAN_BODY })
  const feet = character.advance(0, { wishX: 0, wishZ: 0 })
  assert.deepEqual([...feet], [0, 0, 0])
  assert.deepEqual(asked, [], 'no carrier asked')
})
