import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from './index.ts'
import { geometry } from '../geometry/index.ts'
import { offsetSwitchesSet, offsetSwitchesOf } from './offsetSwitches.ts'

// What an object does to the grass under it (`Object3D.grassUnder`): `auto` by default, one of
// `auto`, `clear`, `keep`, refused by name otherwise, saved where set and copied with the node.
test('grassUnder is auto by default, one of auto, clear and keep, saved where set, copied', () => {
  const rock = object.mesh(geometry.box(1, 1, 1))
  assert.equal(rock.grassUnder, 'auto')
  assert.deepEqual(offsetSwitchesSet(rock), {})
  const revision = offsetSwitchesOf(rock).revision
  rock.grassUnder = 'keep'
  assert.equal(rock.grassUnder, 'keep')
  assert.equal(offsetSwitchesOf(rock).revision, revision + 1, 'a reader hears it')
  assert.deepEqual(offsetSwitchesSet(rock), { grassUnder: 'keep' })
  for (const value of ['none', true, 0, null])
    assert.throws(() => (rock.grassUnder = value as never), /grassUnder/)
  assert.equal(rock.grassUnder, 'keep', 'a refused write changes nothing')
  const other = object.mesh(geometry.box(1, 1, 1))
  other.copy(rock)
  assert.equal(other.grassUnder, 'keep')
  rock.grassUnder = 'clear'
  assert.equal(rock.grassUnder, 'clear')
})
