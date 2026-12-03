// A GROUP GIVEN WAY TO IS DRAWN, PROVEN IN THE SAME CUT (#1618): an instance of a run-time assembly
// gives way to its merged mesh only once the cut proves that mesh drawn (`rootParentWgsl.ts`,
// `standInDrawn`), its mirror the oracle's (`../oracle/predicates.fixture.ts`); a group of the
// placement tree culls its instances whole only on the one stand-in its members name, proven the same
// way (`TREE_STAND_IN`, `outsideGroupRootParent`), whatever the others.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { DAG_ROOT_PARENT_WGSL } from './rootParentWgsl.ts'
import { DAG_SELECTION_SHADER } from './selectionShader.fixture.ts'
import { standInDrawn, type StandInCut } from '../oracle/predicates.fixture.ts'
import { outsideRootParent } from '../oracle/nodeVerdict.fixture.ts'
import { STAND_IN_FREE, STAND_IN_MIXED, STAND_IN_WAITING, STAND_IN_WORD } from '../frameTable.ts'
import { TREE_PARENT_ERROR, TREE_PARENT_SPHERE, TREE_STAND_IN } from '../nodeLayout.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import { OCCLUSION_TWO_PASS } from './occlusionWgsl.ts'
import { TREE_REFIT_WGSL } from '../tree/treeRefitWgsl.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'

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

test('a group culls its instances whole only on the one stand-in its members name, proven', () => {
  const text = wgslSource(DAG_ROOT_PARENT_WGSL)
  assert.match(
    text,
    new RegExp(
      `fn outsideGroupRootParent[^]*let word=treeWord\\(t,${TREE_STAND_IN}u\\);\n return word!=${STAND_IN_MIXED}u&&standInDrawn\\(word\\);`,
    ),
  )
  // No word of the whole cut decides a group: none is read, none stamped.
  assert.doesNotMatch(text, /work\[/)
  assert.doesNotMatch(DAG_SELECTION_SHADER, /noteStandIns/)
  // The refit fits the one stand-in its parented members name, several mixed.
  const refit = wgslSource(TREE_REFIT_WGSL)
  assert.match(refit, new RegExp(`let word=framesWord\\(w,${STAND_IN_WORD}u\\);`))
  assert.match(refit, new RegExp(`else if\\(word!=standIn\\)\\{standIn=${STAND_IN_MIXED}u;\\}`))
  assert.match(
    refit,
    new RegExp(
      `treeSetWord\\(params\\.base\\+j,${TREE_STAND_IN}u,select\\(${STAND_IN_FREE}u,standIn,held\\)\\);`,
    ),
  )
})

/** `outsideGroupRootParent` of the shipped kernel run in JavaScript over one far group, its error
 *  too small to show, whose members share stand-in `word` (`TREE_STAND_IN`); `parked`, the ranks
 *  the cut holds parked. */
function farGroup(word: number, parked: number[] = []) {
  const tree = new Map<number, number>([
    [TREE_PARENT_ERROR, f32Bits(0.5)],
    [TREE_PARENT_SPHERE + 2, f32Bits(-1e6)],
    [TREE_PARENT_SPHERE + 3, f32Bits(1)],
    [TREE_STAND_IN, word],
  ])
  const kernel = shaderRun<{ outsideGroupRootParent(t: number): boolean }>(
    DAG_SELECTION_SHADER,
    ['outsideGroupRootParent'],
    {
      cutView: {
        occlusion: OCCLUSION_TWO_PASS,
        serial: 7,
        worldCount: 4096,
        cameraWorld: [0, 0, 0],
        view: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
        pixelError: 1,
        pixelScale: [0, 1000],
        perspective: 1,
        near: 0.1,
      },
      OCCLUSION_TWO_PASS,
      treeWord: (_: number, k: number) => tree.get(k) ?? 0,
      rootOf: (s: number) => (parked.includes(s) ? NO_INDEX : 0),
      placed: () => {},
      placedScale: 1,
      filteredOut: () => false,
      markOf: () => 0,
    },
  )
  return kernel.outsideGroupRootParent(5)
}

test('a group culls its instances whole on its own stand-in alone, whatever the others', () => {
  // One stand-in waiting or parked elsewhere in the scene, or more stand-ins than any list could
  // hold: every other group still culls whole, none reading another's.
  assert.equal(farGroup(STAND_IN_FREE, [9]), true, 'a compiled assembly’s group')
  assert.equal(farGroup(3 + 1, [9]), true, 'its stand-in drawn, another parked')
  assert.equal(farGroup(4000 + 1), true, 'its stand-in one of thousands')
  // Its own unproven, or members naming several: tested one by one. Doubt draws.
  assert.equal(farGroup(3 + 1, [3]), false, 'its own stand-in parked')
  assert.equal(farGroup(STAND_IN_WAITING), false, 'its own stand-in waiting')
  assert.equal(farGroup(STAND_IN_MIXED), false, 'members naming several')
})

test('the oracle gives way as the kernel does: on the group, then on its stand-in proven', () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const frames = { views: [identity], scales: [1], focal: 1000, near: 0.1, perspective: 1 }
  const far = [0, 0, -1e6, 1]
  const gives = (word?: number) =>
    outsideRootParent(
      { ...frames, pixelError: 1 },
      0,
      0.5,
      far,
      word === undefined
        ? undefined
        : {
            word,
            cut: cutOf({ rootOf: (s) => (s === 2 ? NO_INDEX : 0) }),
          },
    )
  assert.equal(gives(), true, 'a compiled assembly’s instance')
  assert.equal(gives(STAND_IN_FREE), true)
  assert.equal(gives(1 + 1), true, 'its stand-in drawn')
  assert.equal(gives(2 + 1), false, 'its stand-in parked: drawn by itself')
  assert.equal(gives(STAND_IN_WAITING), false, 'its stand-in waiting')
})
