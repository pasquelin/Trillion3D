import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../commands.ts'
import { writeRagdollShot, writeRagdollWeapon } from './ragdollCommands.ts'
import { RAGDOLL_SHOT_WORDS, RAGDOLL_WEAPON_WORDS } from './ragdollLayout.ts'

test("a shot writes each reaction's slot: one its list leaves out is 0, never the last shot's", () => {
  const writer = new CommandWriter()
  const hit = { point: [0, 1, 0], impulse: [0, 0, -5] }
  writeRagdollShot(writer, 7, 2, hit, [1, 1, 1, 1, 1], 4)
  writeRagdollShot(writer, 7, 2, hit, [0.5], 1)
  const words = writer.take()
  const second = new Float32Array(
    words.buffer,
    words.byteOffset + RAGDOLL_SHOT_WORDS * 4,
    RAGDOLL_SHOT_WORDS,
  )
  assert.deepEqual([...second.subarray(9, 14)], [0.5, 0, 0, 0, 0])
  assert.equal(words[2 * RAGDOLL_SHOT_WORDS - 1], 1, 'its arms')
})

test('a weapon the other hand holds says so in a word, as the module reads it', () => {
  const writer = new CommandWriter()
  const line = { muzzle: [0, 0, 0.3], direction: [0, 0, 1] }
  writeRagdollWeapon(writer, 7, { side: 1, body: 3 }, line, [0, 0.1, 0.2])
  writeRagdollWeapon(writer, 7, { side: 1, body: 3 }, line, null)
  const words = writer.take()
  assert.deepEqual([words[13], words[RAGDOLL_WEAPON_WORDS + 13]], [1, 0])
})
