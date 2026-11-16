// A possession asked from a avatar's `onPossessed` or `onUnpossessed` — a `possess`, an `unpossess`,
// a `kind` written — waits for the one under way, then runs, the last asked winning: as Unreal's
// game mode respawns on its own tick, never inside `UnPossessed`. None runs inside another, so a
// respawn loop ends; and nothing is taken or made once the controls are disposed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { handWorld, linked, respawning, told } from './controlsHand.fixture.ts'

/** To a nanometre: the orbit given back between a death and its respawn re-reads the camera. */
const rounded = (v: number[]) => v.map((x) => Math.round(x * 1e9) / 1e9 + 0)

test('a `possess` from the avatar’s `onUnpossessed` comes after the `unpossess` it answers, and holds its avatar', () => {
  const { controls, frame } = handWorld()
  const heard: string[] = []
  const c = told(heard, 'C')
  controls.possess(told(heard, 'A', () => controls.possess(c)))
  frame()
  controls.unpossess()
  assert.deepEqual(heard, ['A+', 'A-', 'C+'])
  assert.deepEqual([controls.kind, controls.avatar], ['avatar', c])
  // The kind before the first possession is still the one given back.
  controls.unpossess()
  assert.deepEqual(heard.slice(3), ['C-'])
  assert.deepEqual([controls.kind, controls.avatar], ['orbit', null])
  controls.dispose()
})

test('a `possess` from the avatar’s `onUnpossessed` comes after the `possess` it answers: the last asked in hand', () => {
  const { controls, frame } = handWorld()
  const heard: string[] = []
  const b = told(heard, 'B'),
    c = told(heard, 'C')
  controls.possess(told(heard, 'A', () => controls.possess(c)))
  frame()
  controls.possess(b)
  assert.deepEqual(heard, ['A+', 'A-', 'B+', 'B-', 'C+'])
  assert.deepEqual([controls.kind, controls.avatar], ['avatar', c])
  controls.unpossess()
  assert.deepEqual([controls.kind, controls.avatar], ['orbit', null])
  controls.dispose()
})

test('an `unpossess` from the avatar’s `onUnpossessed` comes after the `possess` it answers: nothing in hand', () => {
  const { controls, frame } = handWorld()
  const heard: string[] = []
  controls.possess(told(heard, 'A', () => controls.unpossess()))
  frame()
  controls.possess(told(heard, 'B'))
  assert.deepEqual(heard, ['A+', 'A-', 'B+', 'B-'])
  assert.deepEqual([controls.kind, controls.avatar], ['orbit', null])
  controls.dispose()
})

test('a `possess` from the avatar’s `onUnpossessed` comes after the `kind` written, and gives that kind back', () => {
  const { controls, frame } = handWorld()
  const heard: string[] = []
  const c = told(heard, 'C')
  controls.possess(told(heard, 'A', () => controls.possess(c)))
  frame()
  controls.kind = 'fly'
  assert.deepEqual(heard, ['A+', 'A-', 'C+'])
  assert.deepEqual([controls.kind, controls.avatar], ['avatar', c])
  controls.unpossess()
  assert.equal(controls.kind, 'fly')
  controls.dispose()
})

test('a avatar respawned from `onUnpossessed` is the one in hand: three deaths, three respawns', () => {
  const { view, controls, frame } = handWorld()
  const heard: string[] = [],
    scene = linked()
  const { spawn, made } = respawning(scene, (avatar) => controls.possess(avatar), heard)
  controls.possess(spawn())
  frame()
  for (let death = 1; death <= 3; death++) {
    const dead = made[death - 1],
      stood = rounded(view.camera.position.toArray())
    scene.remove(dead.body)
    frame()
    assert.equal(controls.avatar, made[death], `respawned after death ${death}`)
    // Taken in the frame of the death, it steps from the next: the camera stands still meanwhile.
    assert.deepEqual(rounded(view.camera.position.toArray()), stood, `death ${death}`)
    frame()
  }
  assert.equal(made.length, 4)
  assert.deepEqual(heard, ['P1+', 'P1-', 'P2+', 'P2-', 'P3+', 'P3-', 'P4+'])
  controls.dispose()
})

test('a respawn from every `onUnpossessed` ends each change with one avatar in hand — lost, unpossessed, a kind written —', () => {
  const { controls, frame } = handWorld()
  const heard: string[] = [],
    scene = linked()
  const { spawn, made } = respawning(scene, (avatar) => controls.possess(avatar), heard)
  controls.possess(spawn())
  frame()
  scene.remove(made[0].body)
  frame()
  assert.deepEqual([made.length, controls.avatar], [2, made[1]], 'lost: one respawn')
  controls.unpossess()
  assert.deepEqual([made.length, controls.avatar], [3, made[2]], 'unpossessed: one respawn')
  controls.kind = 'orbit'
  assert.deepEqual([made.length, controls.avatar], [4, made[3]], 'a kind written: one respawn')
  // Disposed, the respawn its avatar asks is dropped: nothing in hand, nothing told after.
  controls.dispose()
  assert.equal(made.length, 5)
  assert.equal(controls.avatar, null)
  assert.equal(heard.at(-1), 'P4-', 'the avatar respawned on dispose is never taken')
})

test('the controls disposed from a avatar’s `onUnpossessed` make nothing more: no listener left on the canvas', () => {
  for (const change of ['unpossess', 'possess', 'kind'] as const) {
    const { controls, frame, surface, made } = handWorld()
    const heard: string[] = []
    // The controls disposed, then a respawn asked: it takes nothing, and nothing asks a frame.
    const respawn = told(heard, 'R'),
      after = { frames: -1 }
    const dispose = () => {
      controls.dispose()
      after.frames = made.frames
      controls.possess(respawn)
    }
    controls.possess(told(heard, 'A', dispose))
    frame()
    if (change === 'unpossess') controls.unpossess()
    else if (change === 'possess') controls.possess(told(heard, 'B'))
    else controls.kind = 'fly'
    assert.equal(surface.listeners(), 0, change)
    assert.equal(made.frames, after.frames, `${change}: no frame asked of the world disposed`)
    // The avatar in hand told it was let go of, once; the one the change would have taken never told
    // it was taken by controls already gone.
    assert.deepEqual(heard, ['A+', 'A-'], change)
    assert.equal(controls.avatar, null, change)
    // Disposed, nothing more is taken, made, given back or switched.
    const kind = controls.kind
    controls.possess(told(heard, 'C'))
    controls.unpossess()
    controls.kind = change === 'kind' ? 'orbit' : 'fly'
    controls.follow()
    frame()
    assert.equal(surface.listeners(), 0, change)
    assert.deepEqual(heard, ['A+', 'A-'], change)
    assert.deepEqual([controls.kind, made.frames], [kind, after.frames], change)
  }
})

test('a avatar taken sweeps its arm through the physics’ probe of its body', () => {
  const probed: Object3D[] = []
  const { controls, frame } = handWorld('orbit', { probe: (node) => (probed.push(node), null) })
  const a = told([], 'A'),
    b = told([], 'B')
  controls.possess(a)
  frame()
  controls.possess(b)
  frame()
  assert.deepEqual(probed, [a.body, b.body])
  controls.dispose()
})

test('no change runs inside another: one asked from a callback is told once that callback returned', () => {
  const { controls } = handWorld()
  const heard: string[] = []
  const b = told(heard, 'B')
  controls.possess(
    told(heard, 'A', () => {
      controls.possess(b)
      heard.push('A done')
    }),
  )
  controls.unpossess()
  assert.deepEqual(heard, ['A+', 'A-', 'A done', 'B+'])
  assert.equal(controls.avatar, b)
  controls.dispose()
})

test('a possession asks the frame that shows what was taken; a kind written asks none', () => {
  const { controls, made } = handWorld()
  const before = made.frames
  controls.kind = 'fly'
  controls.kind = 'orbit'
  assert.equal(made.frames, before, 'a kind written')
  controls.possess(told([], 'A'))
  assert.equal(made.frames, before + 1, 'a avatar taken')
  controls.unpossess()
  assert.equal(made.frames, before + 2, 'given back')
  controls.dispose()
})

test('a refusal is thrown at the call, from a avatar’s callback too: that callback stops, reported, the others told', () => {
  const { controls, frame, reported } = handWorld()
  const heard: string[] = []
  const c = told(heard, 'C'),
    d = told(heard, 'D')
  // The vehicle controls with no vehicle, refused in `onUnpossessed`: the `possess` after them in
  // that callback is never asked.
  controls.possess(told(heard, 'A', () => ((controls.kind = 'vehicle'), controls.possess(c))))
  frame()
  controls.unpossess()
  assert.deepEqual([controls.kind, controls.avatar], ['orbit', null])
  assert.deepEqual(
    reported.map((error) => (error as { code: string }).code),
    ['NO_VEHICLE'],
  )
  assert.throws(() => (controls.kind = 'vehicle'), { code: 'NO_VEHICLE' }, 'at the call')
  controls.possess(d)
  assert.deepEqual(heard, ['A+', 'A-', 'D+'])
  assert.equal(controls.avatar, d)
  controls.dispose()
})

test('a avatar’s callback that throws on dispose is reported, and the dispose finishes', () => {
  const { controls, frame, surface, reported } = handWorld('character')
  controls.possess({
    body: new Object3D(),
    onUnpossessed() {
      controls.kind = 'vehicle'
    },
  })
  frame()
  const thrown = new Error('the page’s own')
  const other = handWorld()
  other.controls.possess({
    body: new Object3D(),
    onUnpossessed() {
      throw thrown
    },
  })
  controls.dispose()
  other.controls.dispose()
  assert.equal(surface.listeners(), 0, 'the canvas let go of whatever the callback threw')
  assert.equal(other.surface.listeners(), 0)
  assert.deepEqual(
    reported.map((error) => (error as { code: string }).code),
    ['NO_VEHICLE'],
  )
  assert.deepEqual(other.reported, [thrown])
})

test('the controls disposed with a avatar in hand read none: nothing in hand, nothing given back', () => {
  const { controls, frame } = handWorld()
  controls.vehicle = { drive() {} }
  controls.kind = 'vehicle'
  const heard: string[] = []
  controls.possess(told(heard, 'A'))
  frame()
  controls.dispose()
  assert.deepEqual([controls.kind, controls.avatar, heard], ['none', null, ['A+', 'A-']])
  // The vehicle taken away, nothing is given back, nothing refused.
  controls.vehicle = null
  controls.unpossess()
  assert.equal(controls.kind, 'none')
})

test('a new camera followed from `onUnpossessed` while the controls are disposed makes nothing', () => {
  const probed: Object3D[] = []
  const { controls, frame, surface } = handWorld('orbit', {
    probe: (node) => (probed.push(node), null),
  })
  const avatar = told([], 'A', () => controls.follow())
  controls.possess(avatar)
  frame()
  controls.dispose()
  assert.deepEqual([probed, surface.listeners()], [[avatar.body], 0], 'no controller made again')
})
