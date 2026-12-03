// A GROUP GIVEN WAY TO IS DRAWN, PROVEN IN THE SAME CUT (#1618): an instance of a run-time assembly
// gives way to its merged mesh only once the cut proves that mesh drawn (`rootParentWgsl.ts`,
// `standInDrawn`), its mirror the oracle's (`../oracle/predicates.fixture.ts`); a group of the
// placement tree culls its instances whole only in a cut that proved every stand-in it names
// (`noteStandIns`, `outsideGroupRootParent`), the host listing them (`../standIns.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { DAG_ROOT_PARENT_WGSL } from './rootParentWgsl.ts'
import { DAG_SELECTION_SHADER } from './selectionShader.fixture.ts'
import { standInDrawn, type StandInCut } from '../oracle/predicates.fixture.ts'
import { STAND_IN_FREE, STAND_IN_WAITING, STAND_IN_WORD } from '../frameTable.ts'
import { nameStandIn, sendStandIns, STAND_IN_ROWS } from '../standIns.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { VIEW_UNIFORM_STRUCT } from '../viewLayout.ts'

/** A cut of four placements whose every one is drawn, but where `spoil` says. */
const cutOf = (spoil: Partial<StandInCut> = {}): StandInCut => ({
  worldCount: 4,
  rootOf: () => 0,
  scaleOf: () => 1,
  filtered: () => false,
  outsideDistance: () => false,
  ...spoil,
})

test('a stand-in is drawn only when the cut holds it unparked, scaled, seen and within its distances', () => {
  const at = (rank: number) => rank + 1
  assert.equal(standInDrawn(at(2), cutOf()), true, 'drawn')
  assert.equal(standInDrawn(STAND_IN_FREE, cutOf({ worldCount: 0 })), true, 'a compiled assembly')
  assert.equal(standInDrawn(STAND_IN_WAITING, cutOf()), false, 'no rank reads it yet')
  assert.equal(standInDrawn(at(4), cutOf()), false, 'past the cut’s placements')
  assert.equal(standInDrawn(at(2), cutOf({ rootOf: () => NO_INDEX })), false, 'parked')
  assert.equal(standInDrawn(at(2), cutOf({ scaleOf: () => 0 })), false, 'a world of no scale')
  assert.equal(standInDrawn(at(2), cutOf({ scaleOf: () => NaN })), false, 'a world of no number')
  assert.equal(standInDrawn(at(2), cutOf({ filtered: (s) => s === 2 })), false, 'filtered')
  assert.equal(standInDrawn(at(2), cutOf({ outsideDistance: () => true })), false, 'too far')
})

test('the kernel gives way only on its stand-in proven, as the oracle does', () => {
  const text = wgslSource(DAG_ROOT_PARENT_WGSL)
  assert.match(text, new RegExp(`return standInDrawn\\(framesWord\\(w,${STAND_IN_WORD}u\\)\\);`))
  assert.match(text, new RegExp(`if\\(word==${STAND_IN_FREE}u\\)\\{return true;\\}`))
  assert.match(text, /let s=word-1u;\n if\(s>=cutView\.worldCount\)\{return false;\}/)
  assert.match(text, /if\(root==NO_INDEX\)\{return false;\}/)
  assert.match(text, /if\(!\(placedScale>0\.0\)\|\|filteredOut\(s\)\)\{return false;\}/)
  assert.match(text, /outsideDrawDistance\(s,mark,nodeAt\(root\)\)/)
})

test('a group culls its instances whole only in a cut that proved every stand-in it names', () => {
  const text = wgslSource(DAG_ROOT_PARENT_WGSL)
  assert.match(
    text,
    /fn outsideGroupRootParent[^]*if\(atomicLoad\(&work\[standInBase\(\)\]\)==cutView\.serial\)\{return false;\}/,
  )
  assert.match(
    text,
    /if\(!standInDrawn\(atomicLoad\(&work\[standInBase\(\)\+1u\+i\]\)\)\)\{atomicMax\(&work\[standInBase\(\)\],cutView\.serial\);\}/,
  )
  assert.match(text, new RegExp(`count>${STAND_IN_ROWS}u\\)\\{atomicMax`))
  // The prepare proves them first of all, before it resets or deposits anything.
  assert.match(DAG_SELECTION_SHADER, /fn dagPrepare[^]*?noteStandIns\(i\);\n if\(i==0u\)\{/)
  assert.match(VIEW_UNIFORM_STRUCT, /serial:u32,standInCount:u32,/)
})

test('the host lists each stand-in its placements name once, again only as the list changes', () => {
  const packed = {
    worldCount: 4,
    parentNode: Uint32Array.of(7, 7, NO_INDEX, 7),
    standIn: Uint32Array.of(3, 3, 9, STAND_IN_WAITING),
  }
  const sent: number[][] = [],
    send = (words: Uint32Array) => sent.push([...words])
  const work = {}
  // A placement that names no group names no stand-in the cut tests.
  assert.equal(sendStandIns(packed, work, send), 2)
  assert.deepEqual(sent, [[3, STAND_IN_WAITING]])
  assert.equal(sendStandIns(packed, work, send), 2, 'unchanged: nothing sent')
  assert.equal(sent.length, 1)
  // A second placement naming 3: the same list.
  nameStandIn(packed, STAND_IN_FREE, 3)
  sendStandIns(packed, work, send)
  assert.equal(sent.length, 1)
  // The waiting one given its rank: the list changes.
  nameStandIn(packed, STAND_IN_WAITING, 5)
  assert.equal(sendStandIns(packed, work, send), 2)
  assert.deepEqual(sent.at(-1), [3, 5])
  // Another buffer holds none of it: sent again.
  sendStandIns(packed, {}, send)
  assert.equal(sent.length, 3)
  // Past its room, a count no list holds: every cut stamped, no group culled whole.
  for (let k = 0; k < STAND_IN_ROWS; k++) nameStandIn(packed, STAND_IN_FREE, 100 + k)
  assert.equal(sendStandIns(packed, work, send), STAND_IN_ROWS + 1)
})
