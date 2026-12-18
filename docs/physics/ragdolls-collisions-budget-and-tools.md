# Ragdolls: collisions, bullets, level of detail and tools

Part of [Physics](../PHYSICS.md).

- **Collisions while it lives** (`collision`, `part.collision`, `selfCollision`, `struckBy`;
  RAGDOLL_COLLISION). `ragdoll.collision` takes the engine's `CollisionOptions` (profile, object
  type, responses, enabled) at run time, a part's `collision` its own over it (`null`: the
  ragdoll's); set, its parts collide so from the next step, what they now pass through or what lay
  on them woken; set as they stand, nothing is sent.
  `selfCollision` false lets none of its parts meet another (true: each but its parent and those it
  overlaps at rest, as made); `partsApart` reads those pairs, from its asset on its skeleton at rest
  (every pair with `selfCollision` false). A part meeting another of its own body is told to no
  listener: hearing it would ask every contact the world makes whether both sides are one body's.
  `struckBy` lists the channels whose moving bodies' blows its stagger answers (`null`: every
  one; `[]`: none, its parts colliding all the same). `on('struck', fn)` tells each such blow its
  reflexes answer, `fn(part, by)` — the part struck and what struck it —, through the step's event
  words; while none listens the module writes none (RAGDOLL_COLLISION's `struck` flag). Row
  `collisions`: a crate thrown at it passes through a body set to ignore its channel, and is
  stopped once set to stop it.
- **Bullets** (`tuning.bullet`, row `bullets`; none of it at the defaults). Past its push and the
  shot's reactions, a bullet WOUNDS: the struck part and all hanging from it give `give` as a
  hit's stagger gives, whatever the push, for `weak`, then gather over `recover`; it WEARS the
  whole body by `wear` — what every grip, lift, drag and throw has of its strength —; each hit adds
  to what the last left by `adds` (0 the larger, 1 its share of what was left whole: a burst lands
  on a body already yielding and brings it down); struck on a bone — the pelvis, the chest, a
  shoulder, the neck, the head — its muscles' snap is `bone` times as strong and its wound as many
  times less, its push and its turn the bullet's own; and it STARTLES: `act('flinch')` at `flinch`
  of its weight from where the bullet came — its guard up, its trunk bent away, its knees dipped
  (it is `'acting'` meanwhile). A showing's
  stimulus `{ kind: 'shot', role, side, toward, speed }` is a bullet with the shot's own reactions.
  A burst is the page's: one `shot` after another.
- **Bumps** (`tuning.bump`, `struckBy`, row `bump`). A moving body striking a part counts as a hit
  past `stagger.struck` — a static body never —, felt `bump.felt` as strongly: the stagger's own
  law, fed by the contacts the module reports, nothing a step. With `bump.share` (none at the
  default: the whole blow, whoever moved; the row sets 1) it is felt by the share of the blow the
  striking body brings — its own speed into the part over the floor the ragdoll stands on, over
  the speed the two closed at —: all of it for a crate thrown at a body standing, none for a crate
  the body walks into, on a moving deck as on the ground. A contact's event names the part it met
  (`event.part`, the one `hit` and `shot` take).
- **A leg swept** (`tuning.slip.sweep`, row `legSweep`, law 14; none at the default: the leg
  takes the blow). A blow past a touch on a planted leg's shin or foot is, by `sweep`, what the
  ground must hold that sole against over the step beside its share of the body's weight — the
  ground's own friction cone, a blow lifting the sole pressing it the less —: past it, the sole is
  thrown off its plant, its leg's mass moved, and slides on as a slipping sole until friction stops
  it: across the leg it stands on, its support goes from under it and it falls to that side, unless
  a step of the other catches it; the same blow on its trunk only staggers it; a leg that bears
  nothing keeps its sole.
- **Level of detail.** `budget.physics.ragdolls` (8) are simulated at once, the nearest the eye
  within `simulationRange`; the others are `demoted`: `'active'` ones follow the clip kinematically,
  `'limp'` ones sleep where they lie, until they are among the nearest again, running no reflex:
  paused, their fall's reflexes go on where they were, told once.
  An `'active'` one off its clip — stepping to catch itself, falling, down, hanging, carried,
  seated, afloat — keeps its place within `simulationRange` whoever stands nearer: let go of, its
  clip would stand it up again. One kept down at rest — its get-up off, a curl or a knock-out
  held, or with nothing to stand on — keeps none. One standing on its clip is ranked by where its
  animation stands, not by its body's sway.
  An `'animated'` ragdoll whose clip stands still costs nothing; one whose clip plays costs its
  kinematic moves.
- **Guides.** `helper.ragdoll(model | ragdoll, { capsule, joint, selected, hovered })`, a ragdoll
  made on any root: each
  capsule and each joint's swing cone on its parent, at each `update()` (made again after
  `setAsset`). `guides.pick(ray)`: `{ part, kind: 'capsule' | 'cone', distance }`, the nearest
  shown one the ray meets — a capsule exactly, a cone by its drawn surface — or `null`; `world.raycast` skips guides. `guides.select(pick | null)` and
  `hover(pick | null)` light one each (selection blue, the hovered handle's yellow), the
  selection over the hover.
- **Check.** `await ragdoll.check(asset, root?)`: every problem of an asset, `{ part, field,
message }` each (`part` -1 for the asset itself), the check going on past each, bound to `root`'s
  skeleton: no part, a parent not a part before it, a bone name its skeleton binds none by, a
  bone none of its skeleton's or two parts on one, a role or side none of the contract's, a number
  past its bound (`RAGDOLL_SCHEMA`), a cone's middle turning its cone past a half turn, a
  `tuning` value past its bounds or none of the table's (`tuning.<behaviour>.<value>`, part -1), a
  turn or axis not unit, a plane axis not normal to the twist
  axis. `checkRagdollAsset(asset, hasBone?)` (`trillion3d/llm`) is the same check by rank,
  synchronous. `ragdoll.make` and `setAsset` refuse an asset by its first.
- **Fit at run time.** `await ragdoll.refit(root, { source, ragdoll })`: the asset the compile fits
  with the job's `ragdoll` settings, its bones bound to `root`'s skeleton; `await
ragdoll.fitPart(root, bone, { source, asset })`: the part it fits to `bone` (a rank, or the name
  one bone bears) made a part, its `parent` ranked in `asset` (a model's own by
  default, none on another root). The compiler itself runs it in the page on the root's sources
  ([Ragdoll](../compiler/ragdoll.md#fit-at-run-time)): the same rules, never a second fit; a root
  built raw from a file answers as the model compiled from it.
- **Simulate in the editor.** A world paused while edited (`world.physics.paused`), run while
  simulating; `world.physics.step()` advances it by hand; `ragdoll.mode = 'animated'` stops the
  simulation, the ragdoll at once on its clip; `setAsset` edits it, paused or running. A model the
  editor draws raw — its skinned meshes built in the page, so an edit shows at once — simulates as
  its compiled model does: `ragdoll.make(root, asset)`, its skins ranked as its file ranks them.
- **Schema.** `RAGDOLL_SCHEMA` (`trillion3d/llm`): every field of a part and joint, every control,
  the damping, a shot's reactions, a grab's and a weapon's options, the tuning by behaviour, the
  staging of a showing (`RAGDOLL_STAGING`) by group and the measures, kind, default, bounds, unit
  and meaning — each value its own sentence.
- **Catalogue.** `await ragdoll.catalogue()` (`RagdollCatalogue`): the behaviours by family
  (`RAGDOLL_BEHAVIOURS`, `ragdollBehaviour`) and the closed lists their rows name, the acts
  (`RAGDOLL_ACTS`, `RAGDOLL_ACT_NAMES`), the asset's closed lists and controls (`RAGDOLL_ROLES`,
  `RAGDOLL_CONTROLS`, `RAGDOLL_REFLEXES`, `RAGDOLL_SHOT`…), the staging (`RAGDOLL_STAGING`,
  `stagingValues`) and the tuning with its scales (`RAGDOLL_TUNING`, `defaultTuning`,
  `scaledTuning`, `tuningScale`…) — 33 values, each the very object the package's synchronous
  export of that name is. A family of its own (`ragdollCatalogue`), fetched by the first call, the
  same object at every call: it runs nothing as it loads and loads no ragdoll's code, so a gallery,
  an editor or a form lists the catalogue without the ragdoll family.
