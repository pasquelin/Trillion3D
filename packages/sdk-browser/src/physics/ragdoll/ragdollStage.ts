/**
 * A ROW OF THE CATALOGUE STAGED about a ragdoll (`Ragdoll.show` given a world, `RagdollStaged`):
 * its scene built about the body's place and heading as its animation holds it — a body a staging
 * before left lying given back to it first (`ragdollScenery.ts`) —, the body put on it — on its
 * ledge, its stand, its car's floor, in the air over its drop — and brought into the state its row
 * starts from (`RagdollBehaviour.from`) by its own calls, frame by frame, each start waiting for
 * what its module tells — at rest, gripping, hanging, seated — no longer than its wait
 * (`RAGDOLL_STAGING`): lying after a fall of its own, gripping what `grab` takes, aiming, hanging
 * by both hands — what it stood on taken away once both grip —, carrying its object up, seated in
 * its car; let go in the air, tilted by turning its model about its centre of mass, its run and its
 * spin its parts' own momentum, pushed at their centres of mass (`_strike` of no point: no blow its
 * reflexes answer); the other bodies of its scene made with its asset on the figures the page
 * gives, turned as the body's model stands, on their feet or lying; then what its scene starts. A
 * creature's row is staged on a body of fore and hind legs alone. Aborted
 * (`RagdollStageOptions.signal`), it takes its scene away and rejects with the signal's reason;
 * disposed, the acts it asked about its scene are let go of and its model put back where it found
 * it. The family of its own (`families.ragdollStage`): a page that stages nothing fetches none of
 * it, and it hooks a frame only while a staging goes on and while its scene drives what moves.
 */
import {
  ragdollBehaviour,
  type RagdollBehaviour,
  type RagdollNeed,
  type RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import {
  stagingValues,
  type RagdollStagingValues,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { topOf } from '../../../../sdk-core/src/world/object/hangsUnder.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import type { RagdollActName } from '../../../../sdk-core/src/physics/ragdoll/ragdollActs.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { makeRagdoll } from './ragdollCode.ts'
import { moveModel } from './ragdollGetUp.ts'
import { frameOnAnimation } from './ragdollMake.ts'
import { partMasses } from './ragdollMeasures.ts'
import { frameOf, massOf, partCentre, pointOf, showBehaviour } from './ragdollPerform.ts'
import {
  buildAbout,
  buildNeed,
  clearScenery,
  driveCar,
  hangStand,
  holdsOf,
  layScenery,
  readReach,
  sceneryAt,
  SOLES,
  wayOf,
  type Scenery,
} from './ragdollScenery.ts'
import type {
  Ragdoll,
  RagdollPartControl,
  RagdollPerformParams,
  RagdollStaged,
  RagdollStageOptions,
  RagdollStageWorld,
} from './ragdollTypes.ts'

/** What a staging reads of a row: its id, the state it starts from, what its scene holds, and how
 *  long its showing lasts — what a platform that sets off stops after. */
export type StagedRow = Pick<RagdollBehaviour, 'id' | 'from' | 'needs' | 'within'>
type Drop = Extract<RagdollNeed, { kind: 'drop' }>
type Others = Extract<RagdollNeed, { kind: 'character' }>

/** A step of a staging: `start` once it is reached; then, with `until`, the frames until it holds
 *  — refused past `seconds`, `fails` saying what it did not do —, else `seconds` of frames, or
 *  `frames` of them when given. */
interface Step {
  readonly start?: () => void
  readonly until?: () => boolean
  readonly seconds?: number
  readonly frames?: number
  readonly fails?: string
}

/** The world's up, and no turn. */
const UP = new Vector3(0, 1, 0)
const NO_TURN = [0, 0, 0, 1] as const

/** Whether `ragdoll`'s bodies are made in the simulation. */
const isMade = (ragdoll: Ragdoll) => ragdoll.parts[0]._engine >= 0

/** The pull of `world`'s gravity, m/s². */
function gravityOf(world: RagdollStageWorld) {
  const { x, y, z } = world.physics.gravity
  return length3(x, y, z)
}

/** The scene `model` is in: its topmost node; a `RangeError` for a model in none. */
function rootOf(model: Object3D) {
  if (!model.parent)
    throw new RangeError(`A ragdoll is staged in the scene its model is in: add it to one.`)
  return topOf(model)
}

/** The roles of a creature's legs: a body with one of them is a creature (`RagdollNeed`
 *  `'creature'`). */
const CREATURE_LEGS: ReadonlySet<string> = new Set(['foreLeg', 'hindLeg'])

/** `row`'s refusals before anything is built: its other bodies with no maker of their figures, a
 *  creature's row on a body with no creature's legs. */
function refused(ragdoll: RagdollHandle, row: StagedRow, options: RagdollStageOptions) {
  if (row.needs.some((need) => need.kind === 'character') && !options.another)
    throw new RangeError(`'${row.id}': give the maker of its other bodies (another).`)
  const creature = ragdoll.parts.some((part) => CREATURE_LEGS.has(part.role))
  if (row.needs.some((need) => need.kind === 'creature') && !creature)
    throw new RangeError(
      `'${row.id}' shows a creature: stage it on a body of fore and hind legs ('foreLeg', 'hindLeg'), not this one.`,
    )
}

/**
 * A row staged about a ragdoll, frame by frame (`stageBehaviour`): `RagdollStaged`, the steps it
 * walks, whether it is over and how — staged, or refused (`error`) —, and once over (`done`).
 */
export class RowStaging implements RagdollStaged {
  /** The body staged, its row, its scene, and how it is staged. */
  readonly ragdoll: RagdollHandle
  readonly row: StagedRow
  readonly scenery: Scenery
  readonly options: RagdollStageOptions
  /** `RagdollStaged`'s: the other bodies, the part the first's act is about, the part shown. */
  readonly others: RagdollHandle[] = []
  about?: RagdollPartControl
  part?: RagdollPartControl
  /** Whether it is over — staged, or refused —, what refused it, and a promise of it staged. */
  over = false
  error: Error | null = null
  readonly done: Promise<RowStaging>
  /** Its steps, the one it is at, whether that one began, the seconds and the frames it has
   *  waited; its frame hook while it goes on; what settles or refuses `done`. */
  readonly #steps: Step[]
  #at = 0
  #begun = false
  #waited = 0
  #frames = 0
  #stop: (() => void) | null = null
  #settle: (staged: RowStaging) => void = () => {}
  #refuse: (error: Error) => void = () => {}
  /** A bar's middle once built, a hanging start's stand, the model's place and turn as found and
   *  once raised on its scene, the figures of its other bodies as the page gives them, and the act
   *  its showing asked about its scene's object. */
  #bar?: Vector3
  #stand?: Object3D
  #found: readonly [Vector3, Quaternion] | null = null
  #raised: readonly [Vector3, Quaternion] | null = null
  readonly #figures: (Object3D | undefined)[] = []
  #asked: RagdollActName | null = null
  /** Refuses it with the page's signal's reason once aborted. */
  readonly #abort = () => this.#fail(this.options.signal!.reason)

  constructor(
    ragdoll: RagdollHandle,
    row: StagedRow,
    scenery: Scenery,
    options: RagdollStageOptions,
  ) {
    this.ragdoll = ragdoll
    this.row = row
    this.scenery = scenery
    this.options = options
    this.done = new Promise((settle, refuse) => {
      this.#settle = settle
      this.#refuse = refuse
    })
    // A staging refused rejects `done`; one nobody awaits is no unhandled rejection.
    this.done.catch(() => {})
    options.signal?.addEventListener('abort', this.#abort, { once: true })
    this.#steps = this.#stepsOf()
    this.#advance(0)
    if (this.over) return
    // Frames kept coming while it goes on: a world at rest draws none of itself. Its first frame's
    // delta passed before it was staged — that frame's step is the first to take what it began as
    // it was made —: none of it is waited, as none of the frame a step begins in (`#done`).
    const { world } = scenery
    let first = true
    this.#stop = world.onFrame(({ delta }) => {
      this.#advance(first ? 0 : delta)
      first = false
      if (!this.over) world.invalidate()
    })
    world.invalidate()
  }
  get object() {
    return this.scenery.object
  }
  get nodes() {
    return this.scenery.nodes
  }
  get #wait(): RagdollStagingValues['wait'] {
    return this.scenery.values.wait
  }
  dispose() {
    this.#end()
    this.#letGo()
    clearScenery(this.scenery)
    this.#lower()
    for (const other of this.others.splice(0)) {
      other.dispose()
      other.model.removeFromParent()
    }
  }
  /** What the body was asked about its scene let go of, the bodies it is about taken away: its
   *  ride, its carry, its grips on a bar or an edge, the act its showing asked about the scene's
   *  object. One never asked is let go of as nothing. */
  #letGo() {
    const { ragdoll, row, scenery: s } = this
    if (s.car) ragdoll.act('ride', null)
    if (row.from === 'carrying') ragdoll.act('carry', null)
    if (row.from === 'hanging') ragdoll.release()
    if (this.#asked) ragdoll.act(this.#asked, null)
  }
  /** Its model put back where it found it, the ground it raised it onto taken away — unless moved
   *  since it was put there (a get-up, the page). */
  #lower() {
    const { model } = this.ragdoll
    const [found, raised] = [this.#found, this.#raised]
    const still = raised && model.position.equals(raised[0]) && model.quaternion.equals(raised[1])
    if (!found || !still) return
    model.position.copy(found[0])
    model.quaternion.copy(found[1])
  }

  /** Shows its row once staged (`showBehaviour`) about `params.object`, else its scene's — its
   *  object, or the part of another body its act is about —, a tip and a throw sized for its
   *  world's gravity, a throw aimed at its staging's `throwAt`; an act asked about its scene's is
   *  let go of when it is disposed. */
  _show(params: RagdollPerformParams, stimulus: RagdollStimulus | undefined) {
    const own = params.object ? undefined : (this.object ?? this.about)
    const { world, values } = this.scenery
    const shownIn = { gravity: gravityOf(world), throwAt: values.start.throwAt }
    const given = own ? { ...params, object: own } : params
    this.part = showBehaviour(this.ragdoll, this.row.id, given, stimulus, shownIn)
    const { trigger } = ragdollBehaviour(this.row.id)
    if (own && trigger.kind === 'act' && trigger.object) this.#asked = trigger.act
  }

  /** `seconds` more of the world: the steps walked as far as they go — each begun, then done once
   *  it holds or its time is up —; refused, the scene taken away. */
  #advance(seconds: number) {
    this.#waited += seconds
    if (seconds > 0) this.#frames++
    try {
      for (let step = this.#steps[this.#at]; step; step = this.#steps[++this.#at]) {
        if (!this.#begun) {
          ;[this.#begun, this.#waited, this.#frames] = [true, 0, 0]
          step.start?.()
        }
        if (!this.#done(step, seconds)) return
        this.#begun = false
      }
      this.#end()
      this.#settle(this)
    } catch (error) {
      this.#fail(error)
    }
  }
  /** Refused by `error` while it goes on: its scene taken away, `done` rejected. */
  #fail(error: unknown) {
    if (this.over) return
    this.error = error as Error
    this.dispose()
    this.#refuse(this.error)
  }
  /** Whether `step` is done after a frame of `seconds`: its `until` holds, or its time is up — to
   *  the frame nearest it, a time above none never at the frame it began in: a page's frame
   *  functions run once that frame's steps are taken, and what it began there — its model put on
   *  its scene — is taken by the steps of the frames after (`wait.place`) —, a `RangeError` for an
   *  `until` that did not hold within it. */
  #done(step: Step, seconds: number) {
    if (step.until?.()) return true
    const wait = step.seconds ?? 0
    const due =
      step.frames === undefined
        ? (wait === 0 || this.#frames > 0) && this.#waited + seconds / 2 >= wait
        : this.#frames >= step.frames
    if (due && step.until)
      throw new RangeError(`'${this.row.id}': it did not ${step.fails} within ${step.seconds} s.`)
    return due
  }
  #end() {
    this.over = true
    this.#stop?.()
    this.#stop = null
    this.options.signal?.removeEventListener('abort', this.#abort)
  }

  /** Every step of its staging, in order: the body on its animation — a frame given back to it
   *  when its bodies are simulated —, its scene and its other bodies' figures, those bodies made,
   *  all of them made in the simulation, the other bodies stood, the body put on its scene and on
   *  its feet, what is built about it, the state it starts from, then what its scene starts. */
  #stepsOf(): Step[] {
    const { needs, from } = this.row
    const others = needs.find((need): need is Others => need.kind === 'character')
    const figured: Step[] = others
      ? [
          {
            until: () => this.#figures.filter(Boolean).length === others.count,
            seconds: this.#wait.make,
            fails: "have its other bodies' figures",
          },
          { start: () => this.#makeOthers(others) },
        ]
      : []
    const simulated = isMade(this.ragdoll) && this.ragdoll.mode !== 'animated'
    return [
      { start: () => (this.ragdoll.mode = 'animated'), frames: simulated ? 1 : 0 },
      { start: () => this.#build(others) },
      ...figured,
      {
        until: () => isMade(this.ragdoll) && this.others.every(isMade),
        seconds: this.#wait.make,
        fails: 'have its bodies made in the simulation',
      },
      ...(others ? this.#othersSteps(others) : []),
      ...this.#placeSteps(
        needs.find((need): need is Drop => need.kind === 'drop'),
        from,
      ),
      ...this.#aboutSteps(),
      ...this.#fromSteps(),
      { start: () => this.#begin(others) },
      ...this.#ridingSteps(),
    ]
  }

  /** Its scene about the body's place, read first (`#readPlace`) — a hanging start's stand first,
   *  the ground a platform's top stands over —, and its other bodies' figures asked of the page, at
   *  once or once they come. */
  #build(others: Others | undefined) {
    const s = this.scenery
    this.#readPlace()
    if (this.row.from === 'hanging') this.#stand = hangStand(s)
    for (const need of this.row.needs) buildNeed(s, need)
    for (let k = 0; k < (others?.count ?? 0); k++) {
      const figure = this.options.another!()
      if (!(figure instanceof Promise)) this.#figures[k] = figure
      else
        figure.then(
          (model) => (this.#figures[k] = model),
          (error) => this.#fail(error),
        )
    }
  }
  /** Where its scene is built (`Scenery.at`, `turn`): the point at the body's soles under its root
   *  part (`pointOf`) and its hips' heading about up (`frameOf`), as its animation holds it — its
   *  parts framed there: by the frame given back to it when made, else read anew —, and how far
   *  its body reaches from there (`readReach`), which its wall is kept clear of. */
  #readPlace() {
    const { ragdoll, scenery: s } = this
    if (!isMade(ragdoll)) frameOnAnimation(ragdoll)
    const frame = frameOf(ragdoll)
    s.turn.setFromAxisAngle(UP, Math.atan2(-frame.front.x, -frame.front.z))
    s.at.copy(pointOf(ragdoll, frame, ragdoll.measures, SOLES))
    readReach(s, ragdoll)
  }

  /** Each other body placed — the first `ahead` legs before the body's place and `aside` to its
   *  right, each next turned `around` about that place toward its right —, turned as the body's
   *  model stands and then about up to face its front or its place — whatever way a model faces at
   *  rest —, and made a ragdoll of with the body's asset. */
  #makeOthers(need: Others) {
    const s = this.scenery
    const [qx, qy, qz, qw] = worldPoseOf(this.ragdoll.model).quaternion
    const facing = new Quaternion(qx, qy, qz, qw)
    this.#figures.forEach((model, k) => {
      const around = new Quaternion().setFromAxisAngle(UP, -k * need.around)
      const at = new Vector3(need.aside * s.body.leg, 0, -need.ahead * s.body.leg).applyQuaternion(
        around,
      )
      const yaw = need.faces === 'body' ? Math.atan2(at.x, at.z) : 0
      model!.position.copy(at.applyQuaternion(s.turn).add(s.at))
      model!.quaternion.copy(new Quaternion().setFromAxisAngle(UP, yaw).multiply(facing))
      s.root.add(model!)
      this.others.push(makeRagdoll(model!, this.ragdoll._given) as RagdollHandle)
    })
  }

  /** The other bodies, made: turned their way a moment, then `'active'` on their feet — or let
   *  fall and at rest —, with no get-up. */
  #othersSteps(need: Others): Step[] {
    const each = (call: (other: RagdollHandle) => void) => () => this.others.forEach(call)
    const stood: Step[] = [
      { seconds: this.#wait.turned },
      {
        start: each((other) => {
          other.reflexes = { getUp: 0 }
          other.mode = 'active'
        }),
        seconds: this.#wait.settle,
      },
    ]
    if (need.from !== 'lying') return stood
    const lying: Step = {
      start: each((other) => other.fall()),
      until: () => this.others.every((other) => other.is('settled')),
      seconds: this.#wait.lie,
      fails: 'have its other bodies lie at rest',
    }
    return [...stood, lying]
  }

  /** The body put on its scene: on its animation — since its first step —, its model raised to
   *  stand on it — over a drop, turned `tilt` about its centre of mass —, its scene laid there once
   *  its bodies are — none swept through it —; let go turned or turning, a frame limp, then upright
   *  again: its bodies turned, its animation upright, what it lands back on its feet into; then
   *  `'active'`, a drop's run and spin given, on its feet a moment — but let go in the air. */
  #placeSteps(drop: Drop | undefined, from: StagedRow['from']): Step[] {
    const turned = !!drop && !!(drop.tilt || drop.spin)
    const steps: Step[] = [
      { start: () => this.#place(drop), seconds: this.#wait.place },
      { start: () => layScenery(this.scenery) },
    ]
    if (turned) steps.push({ start: () => (this.ragdoll.mode = 'limp'), frames: 1 })
    const active = () => {
      if (turned) this.#upright()
      this.ragdoll.mode = 'active'
      if (drop) this.#launch(drop)
    }
    steps.push({ start: active, seconds: from === 'falling' ? 0 : this.#wait.settle })
    return steps
  }
  #place(drop: Drop | undefined) {
    const { ragdoll, scenery: s } = this,
      { model } = ragdoll
    const pivot = massOf(ragdoll).centre.addScaledVector(UP, s.stand)
    this.#found = [model.position.clone(), model.quaternion.clone()]
    if (s.stand) moveModel(model, NO_TURN, 0, s.stand, 0)
    this.#raised = [model.position.clone(), model.quaternion.clone()]
    if (!drop?.tilt) return
    const way = wayOf(s, drop.toward ?? 'front')
    const turn = new Quaternion().setFromAxisAngle(UP.clone().cross(way), drop.tilt)
    const at = new Vector3().fromArray(worldPoseOf(model).position)
    const to = at.clone().sub(pivot).applyQuaternion(turn).add(pivot).sub(at)
    moveModel(model, turn.elements, to.x, to.y, to.z)
  }
  #upright() {
    const [at, turn] = this.#raised!
    this.ragdoll.model.position.copy(at)
    this.ragdoll.model.quaternion.copy(turn)
  }
  /**
   * A drop's run and spin, given the body as it is let go: each part not torn off pushed at its
   * centre of mass — its capsule's (`partCentre`) — by its mass — the one it is simulated at
   * (`partMasses`), held near its parent's: its flesh's own sent a 1.6 kg hand off at a quarter of
   * the run and the trunk past it — times the speed the body's run along its way and its turn
   * about its centre of mass, about up across that way, give it there: the whole body's momentum,
   * its turn shared by its parts' masses, their joints carrying it through. A push of its own motion (`_strike` of no point, the engine's plain impulse), no blow:
   * nothing its reflexes answer — no part yields, no guard comes up.
   */
  #launch(drop: Drop) {
    const { ragdoll, scenery: s } = this
    if (!drop.run && !drop.spin) return
    const way = wayOf(s, drop.toward ?? 'front')
    const spin = UP.clone()
        .cross(way)
        .multiplyScalar(drop.spin ?? 0),
      run = (drop.run ?? 0) * s.body.leg,
      masses = partMasses(ragdoll.asset),
      { centre } = massOf(ragdoll, masses)
    masses.forEach((mass, k) => {
      if (ragdoll.parts[k].torn) return
      const lever = partCentre(ragdoll, k).sub(centre)
      const push = spin.clone().cross(lever).addScaledVector(way, run)
      ragdoll._strike(k, null, push.multiplyScalar(mass).toArray(), null)
    })
  }

  /** What is built about the body once it stands — its bar, its platform, its ladder, its water,
   *  the weapon its right hand holds —, a moment to take a weapon. */
  #aboutSteps(): Step[] {
    const build = () => {
      for (const need of this.row.needs)
        this.#bar = buildAbout(this.scenery, this.ragdoll, need) ?? this.#bar
    }
    const armed = this.row.needs.some((need) => need.kind === 'weapon')
    return [{ start: build, seconds: armed ? this.#wait.weapon : 0 }]
  }

  /** The state its row starts from, reached by the body's own calls. */
  #fromSteps(): Step[] {
    const { ragdoll, row } = this,
      wait = this.#wait
    if (row.from === 'lying') {
      const lie = () => {
        ragdoll.reflexes = { getUp: 0 }
        ragdoll.fall()
      }
      // At rest, its muscles its own again where it lies, its get-up off: what its row asks of it
      // on the ground — a rise, a crawl — its muscles do; left limp, they could do none of it.
      const settled = () => ragdoll.is('settled')
      return [
        { start: lie, until: settled, seconds: wait.lie, fails: 'lie at rest' },
        {
          start: () => (ragdoll.mode = 'active'),
          until: settled,
          seconds: wait.lie,
          fails: 'lie at rest',
        },
      ]
    }
    if (row.from === 'gripping') {
      const grip = () => void ragdoll.show('grab')
      return [
        { start: grip, until: () => ragdoll.is('gripping'), seconds: wait.grip, fails: 'grip' },
      ]
    }
    if (row.from === 'aiming')
      return [{ start: () => void ragdoll.show('aim'), seconds: ragdollBehaviour('aim').within }]
    if (row.from === 'hanging') return this.#hangingSteps()
    if (row.from === 'carrying') return [this.#carrying()]
    return []
  }
  /** Hanging: each hand reaching for its hold under its shoulder (`holdsOf`) on its bar or its
   *  platform's edge, and once both grip, its stand taken out of the world — still named among the
   *  scene's `'floor'` nodes —: it hangs. */
  #hangingSteps(): Step[] {
    const { ragdoll, scenery: s } = this,
      wait = this.#wait
    const reach = () => {
      const middle = this.#bar ?? s.edge
      if (!middle)
        throw new RangeError(`'${this.row.id}': a hanging start hangs from a bar or a platform.`)
      const [left, right] = holdsOf(ragdoll, middle)
      ragdoll.grab(left, { hands: -1 })
      ragdoll.grab(right, { hands: 1 })
    }
    const both = () => ragdoll.is('gripLeft') && ragdoll.is('gripRight')
    const drop = () => void this.#stand!.removeFromParent()
    return [
      { start: reach, until: both, seconds: wait.grip, fails: 'take hold with both hands' },
      {
        start: drop,
        until: () => ragdoll.is('hanging'),
        seconds: wait.hang,
        fails: 'hang by its hands',
      },
    ]
  }
  /** Carrying: asked to take up its object in both hands (`act('carry')`), until its hands — which
   *  hold it fast — have risen `lift` over the lowest they gripped at. */
  #carrying(): Step {
    const { ragdoll, scenery: s } = this
    let low = Infinity,
      hands: RagdollPartControl[] = []
    const take = () => {
      if (!s.object)
        throw new RangeError(`'${this.row.id}': a carrying start carries its scene's object.`)
      hands = [ragdoll.part('hand', -1), ragdoll.part('hand', 1)]
      ragdoll.act('carry', { object: s.object })
    }
    const lifted = () => {
      if (!ragdoll.is('gripping')) return false
      const height = (hands[0].position.y + hands[1].position.y) / 2
      low = Math.min(low, height)
      return height - low >= s.values.start.lift * s.body.leg
    }
    return { start: take, until: lifted, seconds: this.#wait.carry, fails: 'hold its object up' }
  }

  /** What its scene starts once the body is staged — a platform set off, the water laid — and its
   *  other bodies, each asked its act along the way to the body's place; the part of the first its
   *  act is about. */
  #begin(others: Others | undefined) {
    for (const begin of this.scenery.begins) begin()
    if (!others) return
    const place = this.ragdoll.parts[0].position
    for (const other of this.others) {
      const from = other.parts[0].position
      const way = new Vector3(place.x - from.x, 0, place.z - from.z)
      if (others.asked) other.act(others.asked, { toward: way })
    }
    if (others.about) this.about = this.others[0].part(others.about, others.side)
  }
  /** Riding: asked to sit in its car (`act('ride')`) until seated, then the car driven. Read from
   *  its row's needs: its steps are laid before its scene is built, its car with it. */
  #ridingSteps(): Step[] {
    const { ragdoll, scenery: s } = this
    if (!this.row.needs.some((need) => need.kind === 'vehicle')) return []
    const sit = () => ragdoll.act('ride', { object: s.object })
    return [
      {
        start: sit,
        until: () => ragdoll.is('seated'),
        seconds: this.#wait.seat,
        fails: 'sit in its seat',
      },
      { start: () => driveCar(s) },
    ]
  }
}

/**
 * Stages `row` about `ragdoll` in `world` (`RowStaging`): its scene built at the body's place — its
 * soles under its root part — and turned with its heading — its hips' —, both as its animation
 * holds it, sized by its measures and `options.staging`, drawn with `options.look`; then walked a
 * step a frame of `world`. Throws `options.signal`'s reason once aborted, and `RangeError` for a
 * staging value past its bounds, a model in no scene, a row with other bodies and no
 * `options.another`, or a creature's row on a body with no creature's legs.
 */
export function stageBehaviour(
  ragdoll: RagdollHandle,
  row: StagedRow,
  world: RagdollStageWorld,
  options: RagdollStageOptions = {},
) {
  options.signal?.throwIfAborted()
  const values = stagingValues(options.staging)
  const root = rootOf(ragdoll.model)
  refused(ragdoll, row, options)
  const { height, leg, toe } = ragdoll.measures
  const body = { height, leg, toe, mass: massOf(ragdoll).mass }
  const drawn = { look: options.look, within: row.within }
  // Its place and heading read by its first steps, on the animation the body is put on.
  const s = sceneryAt(root, new Vector3(), new Quaternion(), body, values, world, drawn)
  return new RowStaging(ragdoll, row, s, options)
}

/** `Ragdoll.show` given a world: the row `id` staged (`stageBehaviour`), then shown
 *  (`RowStaging._show`), its object the staging's unless `params` gives one; its scene taken away
 *  if the showing refuses. */
export async function showStaged(
  ragdoll: RagdollHandle,
  id: string,
  params: RagdollPerformParams = {},
  stimulus: RagdollStimulus | undefined,
  world: RagdollStageWorld,
  options?: RagdollStageOptions,
): Promise<RagdollStaged> {
  const staged = await stageBehaviour(ragdoll, ragdollBehaviour(id), world, options).done
  try {
    // Aborted as it was staged: shown none.
    options?.signal?.throwIfAborted()
    staged._show(params, stimulus)
  } catch (error) {
    staged.dispose()
    throw error
  }
  return staged
}
