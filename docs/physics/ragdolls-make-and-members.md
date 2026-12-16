# Ragdolls

Part of [Physics](../PHYSICS.md).

`await ragdoll.make(root, asset, { collision? })` makes the ragdoll of a skeleton: one capsule
body a part, one swing-twist joint to its parent part, a part kept off its parent and off the parts
it overlaps at rest. `root` is a compiled model, its bones its file's nodes at rest
(`model.skeleton`), or any node whose subtree holds skinned meshes (`mesh.skeleton`), its bones
their joints, ranked as their skeleton says (`animation.skeleton(bones, inverseBindMatrices,
ranks)`, the file's node ranks — a glTF skin's `joints` —, else their rank in `bones`), at their
bind pose in the root's frame. `await model.ragdoll(asset?, { collision? })` is the same call on a
model, the compile's `model.skeleton.ragdoll` when `asset` is left out. `asset` is a
`RagdollAsset` (`packages/sdk-core/src/physics/ragdoll/ragdollAsset.ts`) — its types JSON's (a role a
string, a side a number, a vector a list), so one read from a file is an asset as it stands, the
check, not the type, refusing a wrong value —, bound to the skeleton: a part naming its bone (`boneName`, which the compile writes) moves
the one bone of that name, whatever its rank there — a file saved again ranks its nodes anew —, of
several the one of its rank, a part naming none the bone of its rank (`bone`); `ragdoll.asset` is the asset bound, each `bone`
its bone's rank in the skeleton. Its code is a family of its own, fetched by the first call: a page
with no ragdoll downloads none of it, and its frames run nothing for it. It is simulated while the
root is in a world whose physics runs, whatever a model's `collision`; it is the skinned model's
collision, never its skin at rest ([Compiled models](soft-bodies-budgets-models-and-character.md#compiled-models)); parts are bodies of
`budget.physics.bodies`, of the `Ragdoll` collision profile unless `collision` says otherwise, and
contacts and scene queries name the root (`ragdoll.model`). Refused (`RangeError`, by name): a root
with no skinned mesh below it, skeletons giving two bones one rank, a part naming a bone none
bears, or several none of its rank, and every problem `ragdoll.check` names.

```js
const body = await model.ragdoll()
body.mode = 'active' // stands as animated, reacts to hits
const legs = ['pelvis', 'thigh', 'calf', 'foot']
for (const part of body.parts) part.blend = legs.includes(part.role) ? 0 : 1
body.hit(point, { x: 0, y: 0, z: -40 }) // the upper body flinches, the legs walk on
body.fall() // limp: it braces and guards its head as it falls
body.on('settled', () => body.recover(0.5)) // back to the clip, eased

const man = await other.ragdoll()
man.mode = 'active' // on its feet: it balances, staggers, falls bracing, gets up
man.getUpClips = { faceUp: clips.upFromBack, faceDown: clips.upFromFront }
man.on('lostBalance', () => sound.play('oof'))
man.hit(chest, { x: 0, y: 0, z: -60 }) // steps to catch it; harder, it falls
man.reflexes = { balance: 0, brace: 0, protectHead: 0, writhe: 0, getUp: 0, stagger: 0 } // plain

const guard = await soldier.ragdoll()
guard.mode = 'active'
world.physics.add(joint.fixed(guard.part('hand', 1), rifle, { collide: false })) // in hand
guard.weapon(1, {
  object: rifle,
  muzzle: [0, 0.05, 0.6],
  direction: [0, 0, 1],
  support: [0, 0, 0.3],
})
guard.aim(target.position) // both hands, its line of fire through the point
guard.lookAt(target.position)
guard.shot(point, { x: 0, y: 0, z: -8 }, { knees: 1, arms: 'wound' })
guard.grab(ledge, { hands: 0, strength: 1500 }) // a falling body catches it and hangs
guard.tuning = { teeter: { drop: 0.6 } } // a ledge is 0.6 of its own leg
```

| `ragdoll.`                                    | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Default      | Refusal                                                          |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------- |
| `mode`                                        | `'animated'`: kinematic, follows the clip, pushes what it meets; `'active'`: muscles and hold drive it toward the clip, it reacts to hits; `'limp'`: plain ragdoll. `'animated'` set from another is back on the clip at once, bodies put there still, a paused world's too: the editor's simulation stop; let go from `'animated'` (`'active'`, `'limp'`), each part keeps the speed the clip and the model gave it only as far as they go on moving it, none where they hold it still | `'animated'` | other: `RangeError`                                              |
| `strength`                                    | every part's muscle at once                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 1            | outside 0–4: `RangeError`                                        |
| `hold`                                        | in `'active'`, how firmly parts are held at the clip's place in the world (1 stands as animated; 0 muscles alone: it keeps its shape, not its balance)                                                                                                                                                                                                                                                                                                                                  | 1            | outside 0–1                                                      |
| `parts[i].strength` / `.blend`                | a part's muscle (1 holds its limb out against three times its weight) / how much of its body is drawn (0 the clip exactly; in `'active'` a part of blend 0 is kinematic and holds its children, which alone react)                                                                                                                                                                                                                                                                      | 1 / 1        | outside 0–4 / 0–1                                                |
| `parts[i].pose`                               | a part's own pose over what drives it (`{ plane, normal, twist }`, radians about its joint's plane axis, its normal `twistAxis × planeAxis` and its twist axis; the row `jointPose`; its law: **A part's own pose** below); `null` gives it back; kept over `setAsset`                                                                                                                                                                                                                  | `null`       | the root, a turn outside −π–π or none of the three: `RangeError` |
| `parts[i].position`, `.quaternion`            | where the part's body stands now (the clip's place when `'animated'`)                                                                                                                                                                                                                                                                                                                                                                                                                   | —            | read only                                                        |
| `part(i)`, `part(role, side?)`, `below(part)` | a part, the parts hanging from it                                                                                                                                                                                                                                                                                                                                                                                                                                                       | —            | none: `RangeError`                                               |
| `hit(point, impulse, part?)`                  | pushes the part nearest `point` — or `part`, named, or its rank — (N·s, world); returns it; an `'animated'` part takes none, nor a demoted ragdoll. Asked before the ragdoll is made, or in the frame its mode changes, it lands once its bodies are simulated — the last 16 asked before it is made                                                                                                                                                                                    | —            | a number not finite: `RangeError`                                |
