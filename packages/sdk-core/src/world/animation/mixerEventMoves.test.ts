import test from 'node:test'
import assert from 'node:assert/strict'
// When a move of an action's clock tells what it passed, as Unreal's
// `UAnimInstance::DispatchQueuedAnimEvents` dispatches a tick's notifies once the tick advanced:
// all of it once the update ended, so a listener's stop or restart finds the move whole; a page's
// stop tells the windows it closes before it returns, a seek and a stop of all once the actions
// stand where the page put them, so a listener's seek, stop or play holds and a listener that lets
// an action go moves none out from under the stop; an update a throw ends drops what it passed,
// untold; a pause between two updates closes the windows its action held open, as Unreal ends a
// paused montage's notify states, and so does a clock standing still whose action tells no more; a
// move or a seek onto a lap's seam stands in the lap its pose reads; an update made while the rich
// update was on its way is told once it arrived as it was passed.
import { animation } from './family.ts'
import { Mixer } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { SWING, clip, heard } from './mixerEvents.fixture.ts'
import { lateAndLoadedOf } from './mixerSeek.fixture.ts'
import { told as queue } from './mixerLog.ts'

// The update of layers, masks, fades, events and root motion, as its family installs it.
installRich()

test("a listener's stop finds the move whole: the laps it passed told, its root motion taken", () => {
  for (const [seconds, all] of [
    [1.05, ['stop', 'loop']],
    [2.5, ['stop', 'loop', 'stop', 'loop', 'stop']],
  ] as const) {
    const { mixer, action, told } = heard([{ name: 'stop', time: 0.1 }])
    action.onEvent = (name) => {
      told.push(name)
      action.stop()
    }
    action.play()
    mixer.update(seconds)
    assert.deepEqual([told, action.playingNow], [all, false], `${seconds} s`)
  }
  // Played backward, from the second lap's three quarters past the first lap's.
  const back = heard([{ name: 'stop', time: 0.5 }])
  back.action.onEvent = (name) => {
    back.told.push(name)
    back.action.stop()
  }
  back.action.time = 1.75
  back.action.timeScale = -1
  back.action.play()
  back.mixer.update(1.5)
  assert.deepEqual(back.told, ['stop', 'loop', 'stop'], 'backward')
  // A walk of one second carrying the hips from z 0 to z 2, its listener stopping it at its middle:
  // the move's root motion taken whole, as Unreal takes a tick's before it dispatches its notifies.
  const walk = animation.clip(
    'walk',
    1,
    [animation.vectorTrack('hips.position', [0, 0.5, 1], [0, 1, 0, 0.5, 1, 1, 0, 1, 2])],
    { events: [{ name: 'stop', time: 0.5 }] },
  )
  const walked = (seconds: number) => {
    const root = new Object3D(),
      hips = new Object3D()
    hips.name = 'hips'
    root.add(hips)
    const mixer = new Mixer(root)
    mixer.rootBone = 'hips'
    const action = mixer.play(walk)
    action.rootMotion = true
    action.onEvent = () => action.stop()
    mixer.update(seconds)
    return mixer.rootMotion.position.z
  }
  assert.ok(Math.abs(walked(1) - 2) < 1e-9, `a lap taken whole: ${walked(1)}`)
  assert.ok(Math.abs(walked(2.5) - 5) < 1e-9, `two laps and a half taken whole: ${walked(2.5)}`)
})

test('a once action its listener plays again at its end plays on from its start, told its end', () => {
  const { mixer, action, told } = heard([{ name: 'again', time: 1 }])
  action.loop = 'once'
  action.onEvent = (name) => {
    told.push(name)
    action.stop().play()
  }
  action.play()
  mixer.update(1.5)
  assert.deepEqual([told, action.playingNow, action.time], [['again', 'end'], true, 0])
})

test("an update's closes are told once its pose is written; a page's stop tells them before it returns", () => {
  const { root, mixer, action, told } = heard()
  action.onEventEnd = (name) => told.push(`/${name} at ${root.renderOrder}`)
  action.play()
  mixer.update(0.5)
  mixer.update(0.4)
  assert.deepEqual(told, ['swing', '/swing at 36'], 'the pose at 0.9 s written')
  const stopped = heard()
  stopped.action.play()
  stopped.mixer.update(0.5)
  stopped.action.stop()
  assert.deepEqual(stopped.told, ['swing', '/swing'], 'told before stop returned')
})

test('an update a throw ends drops what it passed, untold, as a dispatch drops what follows a throw', () => {
  const { root, mixer, action, told } = heard()
  action.play()
  // A page's own property of the node's render order, over the node's accessor.
  Object.defineProperty(root, 'renderOrder', {
    configurable: true,
    get: () => 0,
    set: () => {
      throw new Error('a page’s setter threw')
    },
  })
  assert.throws(() => mixer.update(0.5), /a page’s setter threw/)
  assert.equal(queue.count, 0, 'the window it opened dropped, untold')
  // Taken off: the node's accessor stands again.
  Reflect.deleteProperty(root, 'renderOrder')
  mixer.update(0.1)
  assert.deepEqual([told, queue.count], [[], 0], 'nothing told late, nothing left held')
})

test("a pause between two updates closes the windows its action held open, by its mixer's next", () => {
  const { mixer, action, told } = heard()
  action.play()
  mixer.update(0.5)
  action.playingNow = false
  mixer.update(0.1)
  assert.deepEqual([told, action._opened], [['swing', '/swing'], 0])
})

test('a clock standing still closes the windows its action tells no more: its weight gone, its listeners gone', () => {
  for (const gone of ['weight', 'listeners'] as const) {
    const { mixer, action, told } = heard()
    action.play()
    mixer.update(0.5)
    action.timeScale = 0
    if (gone === 'weight') action.weight = 0
    else action.onEvent = action.onEventEnd = null
    mixer.update(0.1)
    const closed = gone === 'weight' ? ['swing', '/swing'] : ['swing']
    assert.deepEqual([told, action._opened], [closed, 0], `its ${gone} gone`)
  }
})

test('windows a late update passed are told once the rich update arrived, as a world that had it told them', () => {
  const { late, loaded } = lateAndLoadedOf(
    () => heard(),
    ({ told, action }) => [...told, action._opened],
    [
      ({ mixer, action }) => {
        action.play()
        for (let f = 0; f < 3; f++) mixer.update(0.4)
      },
      ({ mixer }) => void mixer.update(0),
    ],
    1,
  )
  assert.deepEqual(loaded[1], ['swing', '/swing', 'loop', 0])
  assert.deepEqual(late[1], loaded[1], 'each told once, where its update passed it')
})

test('a seek or a stop made while the rich update was on its way closes the windows a late update opened', () => {
  for (const sought of [true, false]) {
    const { late, loaded } = lateAndLoadedOf(
      () => heard(),
      ({ told, action }) => [...told, action._opened],
      [
        ({ mixer, action }) => {
          action.play()
          mixer.update(0.4)
          if (sought) action.seek(0.9)
          else action.stop()
        },
        ({ mixer }) => void mixer.update(0),
      ],
      1,
    )
    const why = sought ? 'sought out of it' : 'stopped'
    assert.deepEqual(loaded[1], ['swing', '/swing', 0], why)
    assert.deepEqual(late[1], loaded[1], `${why}, once it arrived`)
  }
})

test('a move or a seek onto a seam stands in the lap its pose reads: its window held, no lap more', () => {
  // A third of a second, three of which make 1: `Math.floor(to / third)` is 3 where the pose
  // (`clipTime`) stands at the end of the lap of rank 2.
  const third = 1 / 3,
    to = 1 - Number.EPSILON / 2
  const seam = () => {
    const mixer = new Mixer(new Object3D()),
      track = animation.numberTrack('.renderOrder', [0, third], [0, 40]),
      events = [{ name: 'w', time: 0.25, duration: 1 }],
      action = mixer.clipAction(animation.clip('seam', third, [track], { events })),
      told: string[] = []
    action.onEvent = (name) => told.push(name)
    action.onEventEnd = (name) => told.push(`/${name}`)
    action.onLoop = () => told.push('loop')
    action.play()
    return { mixer, action, told }
  }
  const moved = seam()
  moved.mixer.update(to)
  assert.ok(moved.action.clipTime() > 0.25, 'its pose in the window, at the end of its lap')
  assert.deepEqual([moved.told, moved.action._opened], [['w', 'loop', 'loop'], 1], 'moved there')
  const sought = seam()
  sought.mixer.update(0.3)
  sought.action.seek(to)
  assert.deepEqual([sought.told, sought.action._opened], [['w'], 1], 'sought there')
})

/** Three actions of one mixer, each inside its window, the close of the one of rank `listener`
 *  heard by a listener that lets it go (`_forget`, as a graph disposed), stops them all or plays
 *  the second; what each close told, by its action's name. */
function three(listener: number, does: 'forget' | 'stopAll' | 'play') {
  const mixer = new Mixer(new Object3D()),
    told: string[] = []
  const actions = ['a', 'b', 'c'].map((name, rank) => {
    const action = mixer.clipAction(clip(SWING, name))
    action.onEventEnd = () => {
      told.push(`/${name}`)
      if (rank !== listener) return
      if (does === 'forget') mixer._forget(action)
      else if (does === 'stopAll') mixer.stopAll()
      else actions[1].play()
    }
    return action.play()
  })
  mixer.update(0.5)
  return { mixer, actions, told }
}

test('a stop of all or a scrub tells its closes once its walk ended: a listener moves no action out of it', () => {
  for (const [listener, does] of [
    [0, 'forget'],
    [2, 'forget'],
    [0, 'stopAll'],
    [0, 'play'],
  ] as const) {
    const { mixer, actions, told } = three(listener, does)
    mixer.stopAll()
    const playing = does === 'play' ? [false, true, false] : [false, false, false]
    assert.deepEqual(
      [actions.map((action) => action.playingNow), mixer._playing, told],
      [playing, does === 'play', ['/a', '/b', '/c']],
      `${does} from ${'abc'[listener]}: each stopped, each close told once`,
    )
  }
  // A scrub alike: the actions after the one let go set at the scrub's time, their closes told.
  const { mixer, actions, told } = three(0, 'forget')
  mixer.evaluate(0.9)
  assert.deepEqual(
    [actions.map((action) => [action.playingNow, action.time]), told],
    [
      [
        [false, 0],
        [true, 0.9],
        [true, 0.9],
      ],
      ['/a', '/b', '/c'],
    ],
  )
})

test("a seek's closes are told once it stands at its time: a listener's seek or stop holds", () => {
  const sought = heard()
  sought.action.play()
  sought.mixer.update(0.5)
  sought.action.onEventEnd = () => void sought.action.seek(0.1)
  sought.action.seek(0.9)
  assert.deepEqual([sought.action.time, sought.action.playingNow], [0.1, true], 'sought again')
  const stopped = heard()
  stopped.action.play()
  stopped.mixer.update(0.5)
  stopped.action.onEventEnd = () => void stopped.action.stop()
  stopped.action.seek(0.9)
  assert.deepEqual([stopped.action.time, stopped.action.playingNow], [0, false], 'stopped at 0')
})
