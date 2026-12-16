# Ragdoll

A skinned model gets the ragdoll fitted to its skin at compile time, run by the compiler. It is written into
[`scene-tables.json`](../format/prepared-scene-tables.md#prepared-scene-tables) as `ragdoll` and read
as `model.skeleton.ragdoll` (`RagdollAsset`, `core/physics/ragdoll/ragdollAsset.ts`): a capsule for
each bone that counts, the swing-twist joint to its parent part, its mass and its role in the body.
`null` for a model with no skin, no body worth one (fewer than two parts), or a job naming
`ragdoll: false` (`rust/compiler/tables/ragdoll.rs`). Each part names its bone by its node's rank
(`bone`) and its name (`boneName`, none for an unnamed node); the
page binds and refits it ([Ragdolls](../physics/ragdolls-make-and-members.md#ragdolls)). Every cost is paid at compile
time: one pass over the skinned vertices, then a few over the bones; the runtime reads it once,
O(parts). Every number the fit reads a body by is a setting of the job's `ragdoll` (the table
below), its default the law's own value.

1. **The skin at rest.** One skeleton is fitted: the joints of the published skins make trees, each
   joint under the nearest joint above it, and the tree whose skinned meshes hold the most vertices
   is read (the first by depth, then node, of those holding as many); each mesh is read once by each skin bending it, however many nodes
   place it, so a crowd costs one model. Each vertex is skinned by the joints' rest poses
   (`Σ wᵢ · world(jointᵢ) · inverseBindᵢ · v`) and counts for the bone of its largest weight
   (`vertexWeight: "any"`: every bone weighting it). No published
   node skinned: nothing is read or walked.
   A joint whose rest pose is its bind pose but for the rounding of the file's `f32` numbers
   leaves its vertices exactly where the file has them: its skinning matrix is taken for the
   identity when it moves no point of the figure, along any axis, farther than that rounding can —
   16 `f32` epsilons of the farthest joint's distance from the origin for the bind, and as many
   again for each node from the root down to the joint; with every joint at the origin, where that
   distance is zero, its turn alone is held to as many epsilons, unscaled. For a joint five nodes
   deep that is about 20 µm in a human standing at the origin and about a millimetre in one
   modelled 100 m from it, growing with the joint's depth and that distance: a joint posed off its
   bind by less is read as bound where it stands, one posed farther keeps its offset. A skin with
   no inverse binds is skinned by its joints' worlds as the file has them.
2. **The bones that make a part.**
   - By its name, a finger, a thumb, a toe, an eye, the jaw, a clavicle or shoulder, a helper (IK,
     pole, end, socket, weapon) gives its vertices to the nearest part above that is no neck; a
     bone below a head, a hand or a foot named so (a visor, a prop) too.
   - Then the merge, from the leaves up: a bone whose size — the half diagonal of the box
     around its vertices in its frame, its merged children's sizes added — is under `minBoneSize`,
     or that holds fewer than `minVertices` vertices, joins its parent; one under `minWeldSize` is
     passed over. When no bone is large enough, the merge is tried again at `retryBoneSize`.
     A part named as its parent part is, on its side (a twist bone, a second neck bone), joins it;
     of hands or of feet of one side hanging from one part (a foot and an ankle helper), the one
     holding the most vertices stays, the others give it theirs — a creature's legs side by side
     all stay. `bodyForAll` keeps every bone with a vertex.
   - Several roots are held by the bone above them all, its body
     built from its own vertices and those that joined it, even where it had joined its parent.
3. **Roles and sides** (`rust/compiler/tables/ragdoll/roles.rs`). By the names first
   (`mixamorig:LeftForeArm`, the mannequin's `lowerarm_l`, `forearm.L`, `CC_Base_L_Upperarm`,
   `J_Bip_L_LowerLeg`, `Bip01 L Forearm`, `lShldrBend`); they hold when they name one pelvis, a
   head, and an upper arm and a thigh each side, whatever way the rest pose lies, the chest being
   the spine part the upper arms hang from; a bone whose name holds the word tail or wing
   (`tail_03`, `Wing_L`; a swing, a ponytail none) is one wherever the tree gives its part no role.
   Else the tree
   (`roles/topology.rs`): the pelvis is where three chains or more meet nearest the root; the
   chain reaching highest goes up through the spine to the chest and on through the neck to the
   head, the part past the chain's first holding the most vertices, every part under it the
   head's (a jaw, the eyes, a hat); the pelvis's two chains reaching lowest are the legs, the
   chest's two reaching farthest across the arms. A limb is cut by its segments' lengths, never by
   its parts' ranks, so a twist part shifts nothing: an arm's first part is a clavicle (`other`)
   when shorter than `clavicleLength` of the rest and its joint lies, across the chest's axis
   toward the shoulder, under `clavicleMidline` as far as the next's (a clavicle drawn from the
   sternum lies in front of the axis); a leg's foot is its first part past the second turned
   `footTurn` or more off the vertical at least `endReach` of the way along it (past a bent knee),
   an arm's hand its first part past the second where the chain turns `handTurn` or more (a prop
   held) at least `endReach` of the way to its last joint (past a bent elbow) or splits into
   fingers past `splitReach` of the way (past the elbow), else its first part `endReach` of the
   way to its fingertips (a finger in line with its hand), else its last; the knee or the elbow is
   the joint nearest the share of the way a human's thigh or upper arm takes (`thighShare`,
   `upperArmShare`, after Drillis and Contini); every part under a foot or a hand is the foot's or
   the hand's. Known misses of the tree alone, which named rigs never reach: a
   forearm part within about 2 cm of the wrist, or a long prop held in line (a whip, a chain),
   can become the hand; a rig with no neck part whose head holds a jaw, an eye or a hat kept
   apart makes that part the head and the head a neck; a hat holding more vertices than the head
   is the head; a neck part past the first holding more than the head (a hood, a scarf, a
   creature's long neck) is the head, the head joining it. Human roles only for a body
   standing as one — a head, two thighs and two upper arms, each segment counted once however many
   parts it holds, and a chest leaning less than `uprightAngle` off the vertical through the
   pelvis —. A tree with that
   meeting and no such body is a creature's (`roles/topology/animal.rs`): of the pelvis's chains,
   the one holding the most vertices is the trunk, the two others reaching lowest that stand on
   the ground — their lowest joint within `groundedShare` of the pelvis's height over the lowest
   of all, dropping at least `legDrop` as far as they reach across — its hind legs (`hindLeg`), the
   longest left that never branches its tail (`tail`); the trunk is walked on from meeting to
   meeting through its bulkiest chain that is no limb's, the two chains reaching farthest across
   a meeting, on either side and farther than it lies from the pelvis, its wings (`wing`), and
   the first pair standing on the ground its fore legs (`foreLeg`), where the walk ends; a limb's
   whole subtree is the limb's, its trunk, neck and head `other`, and its facing goes from its
   hind legs and tail to its fore legs or wings. A tree with no meeting, no two hind legs or more
   than `groundChains` chains on the ground at its pelvis (a snake, a spider, an insect)
   has every part `other`. The parts of a segment after its first
   then join it (`bodyForAll` or a bone asked keeps them: a twist part or a second neck part with
   its segment's role, a jaw under a head, a finger or a prop under a hand `other`). A part off
   the middle — farther than `middleShare` of the skeleton's size, the diagonal of the box around
   its bones' origins — takes the side its name says, else the side its rest position lies on
   across the model's facing (glTF faces `+Z`, its left `+X`; the named sides or the feet give
   it); a creature's wing or leg is one side whole, its part lying farthest off the middle telling
   it. The middle and the shortest bone below (`shortestBoneShare`) are shares of the body's own
   size, never fixed lengths, so a rig drawn in centimetres, a child's or a giant's reads as an
   adult's: their default is a centimetre on a skeleton 2.5 m across, an adult's in a T-pose.
4. **Capsules**, in the bone's frame at rest, its scale left out, in metres. The axis: a limb's
   along its bone (an upper arm, a forearm, a thigh, a shank, a creature's tail, wing and leg
   parts), a trunk part's across the body (a pelvis, a spine, a chest), any other's along the bone
   toward its child where the vertices' principal axis lies within `boneSnap` of it, else
   that principal axis (a head, a hand, a foot) — a bone shorter than `shortestBoneShare` of the
   skeleton's size leads none. The axis passes through the middle of the vertices' section across
   it, their extent along two directions across it trimmed to `axialPercentile` at either end,
   never through their mean, which a pad or a cuff on one side draws off the limb; the radius is
   the `radiusPercentile` share of the vertices' distances to it (the skin held but a few stray
   vertices, so a limb lying on the ground sinks none of
   its skin), never under `minRadius`; centred on their extent along it (from
   `1 − axialPercentile` to `axialPercentile`); its cylinder as long as the `lengthPercentile`
   share of the vertices within the radius needs to lie in it, so a rounded head or a tapered end
   ends near the skin and a cap never reaches past the joint. A foot's capsule then rests on its
   sole: moved along gravity until its lowest point is where the share `solePercentile` of its
   vertices lies above, so the body stands on its soles whatever its round section. A part holding
   no vertex (a root held for its children) is a sphere centred on its child parts' joints, its
   radius `emptyRadius` of its narrowest child's.
5. **Joints** at the bone's origin (`rust/compiler/tables/ragdoll/joints.rs`), twisting along the
   bone (toward its child's joint; at a chain's end toward the mean of its vertices, the bone's
   direction as its skin gives it). Their limits are a human's ranges of motion (AAOS, Kapandji;
   `anatomy.rs`), in degrees, measured from the joint's anatomical neutral — standing straight, arms
   along the body —, never from the pose the model rests in, so a T-pose, an A-pose or a model drawn
   with its knees bent gets the same joints; each row is a setting of six degrees — the bend, the
   side turn and the twist, each least then most (`spineLimits`, `neckLimits`, `upperArmLimits`,
   `lowerArmLimits`, `handLimits`, `thighLimits`, `calfLimits`, `footLimits`, `otherLimits`) —,
   these its defaults. A part bends about the axis across its twist and the way it bends toward
   (a hand's toward its palm, the direction across its bone its vertices spread least along once
   it is `palmFlatness` times as wide as it is thick), the body's left across its twist where
   those two lie within `bendAcross` (a sine) of one line:

   | Role                         | Neutral | Bend toward | Bend       | Sideways   | Twist     |
   | ---------------------------- | ------- | ----------- | ---------- | ---------- | --------- |
   | spine, chest (shared)        | rest    | front       | -25 to 80  | ±35        | ±45       |
   | neck, head (shared)          | rest    | front       | -60 to 50  | ±45        | ±80       |
   | upper arm                    | down    | front       | -50 to 180 | -45 to 180 | -90 to 70 |
   | lower arm                    | along   | front       | -3 to 145  | ±5         | ±80       |
   | hand                         | along   | palm        | ±75        | ±25        | ±5        |
   | thigh                        | down    | front       | -30 to 120 | -30 to 45  | ±40       |
   | calf                         | along   | back        | -3 to 140  | ±5         | ±10       |
   | foot                         | carried | up          | -50 to 20  | -20 to 10  | -15 to 35 |
   | pelvis (not the root), other | rest    | front       | ±30        | ±30        | ±15       |

   A creature's wing or leg has three hinges, read from its geometry at rest, never from a part's
   rank nor a share of its height (`hinges.rs`). They lie on its main chain (each step to the
   child holding the most parts; a dewclaw off it); a leg's no lower than the first part reaching
   the chain's lowest point, vertices and joint taken — the part it stands on (a paw, a
   metatarsus, a hoof: its toes past it) —, a wing's anywhere along it. Each joint bent at rest
   by `bentAngle` or more toward the way the limb's middle flexes (a stifle back, an
   elbow forward) is a middle it may have; where none is so bent, every joint is. A middle's root
   is the nearest joint above it bent the other way, else the chain's first, and its lower hinge
   the joint right after it. Of the possible middles, the one kept is the one whose two bones,
   root to middle and middle to lower, are nearest one length, the nearer the body of those as
   even (a femur and a tibia, a humerus and a radius; never a cannon and a pastern). Every other
   part of the limb — a scapula, a paw, a toe, a dewclaw, a digit past a wing's hand — swings as
   an `other` part. The ranges, each row a setting as the person's (`tailLimits`,
   `wingRootLimits`, `wingMiddleLimits`, `wingLowerLimits`, `foreLegRootLimits`,
   `foreLegMiddleLimits`, `foreLegLowerLimits`, `hindLegRootLimits`, `hindLegMiddleLimits`,
   `hindLegLowerLimits`), these its defaults (a Labrador's legs, Jaegger, Marcellin-Little and
   Levine 2002; a stifle and a hock never straight, a carpus past it):

   | Role, hinge              | Neutral | Bend toward | Bend       | Sideways  | Twist |
   | ------------------------ | ------- | ----------- | ---------- | --------- | ----- |
   | tail, each               | rest    | up          | ±30        | ±30       | ±10   |
   | wing root (shoulder)     | rest    | up          | -60 to 80  | ±45       | ±40   |
   | wing middle (elbow)      | along   | front       | -1 to 150  | ±5        | ±10   |
   | wing lower (wrist)       | along   | back        | -1 to 150  | ±5        | ±5    |
   | fore leg root (shoulder) | down    | front       | -60 to 50  | -10 to 30 | ±20   |
   | fore leg middle (elbow)  | along   | front       | 10 to 145  | ±5        | ±20   |
   | fore leg lower (carpus)  | along   | back        | -15 to 145 | ±10       | ±5    |
   | hind leg root (hip)      | down    | front       | -50 to 70  | -15 to 40 | ±20   |
   | hind leg middle (stifle) | along   | back        | 10 to 140  | ±5        | ±10   |
   | hind leg lower (hock)    | along   | front       | 10 to 140  | ±5        | ±10   |

   A bend turns the part toward its direction (flexion), a sideways turn outward on both sides
   (abduction), a twist the front — a foot's sole — toward the middle (internal rotation,
   inversion); the spine's and the chest's parts share the thoracolumbar range, the neck and the
   head the cervical one (`neckShare`, the neck's). The swing cone is centred on the range's
   middle (`planeCentre`, `normalCentre`: a knee's 143° is a cone of 71.5° whose middle is 68.5°
   into its bend), its twist counted from that middle; the rest pose is held `restMargin` inside
   (a model drawn past the human range keeps its rest), a bend measured near the pole it turns
   about — a T-pose arm — weighing by the arc it makes, so rounding in a T-pose never widens a
   shoulder; the rest is held as Jolt tests a swing (the ellipse of the half cones' half sines);
   each cone ends within a half turn of the rest, its middle moved toward the rest where a human
   cone about its own middle would pass it. The shoulder's flexion and abduction each span more
   than a half turn, so its swing is no box's but a cone fixed in the trunk (`shoulderCone`)
   about the arm raised in a plane forward of the frontal plane (the scapular plane, the joint's
   resting position): an ellipse toward overhead and hanging and across, its plane axis turned
   about the arm so the ellipse stays the same in the trunk however the arm rests — as made,
   overhead, forward, out, hanging, the hand behind the back, on the other shoulder and behind
   the head within it; full extension, the arm far behind the frontal plane or far across the
   chest at the shoulder's height, straight back and back-and-up out of it (AAOS: extension 50 to
   60, horizontal abduction 45, horizontal adduction 130). An arm resting near hanging lies along
   the ellipse's long axis, which would end more than a half turn from it: it gets a circle every
   way (`shoulderCone`'s last). Its twist (`upperArmLimits`' last two) is counted from the arm
   held straight out to its side (AAOS's posture), the rest carried there by the shortest arc, so
   a hanging, an A-posed and a T-posed arm turn alike. A twist part kept apart is held straight on its
   segment's part above, a degree each way; the segment's twist is shared between its first part
   and the twist parts it goes on through (the next segment hangs from them), any other (the
   mannequin's, beside the next segment, its correctives and pads under it) held fast. Every
   angle is fdlibm's: the same bytes natively and in the compiler's WebAssembly module.

6. **Masses** (`mass.rs`). A human body `h` metres tall — its human parts' extent along `+Y`, a
   hat or a staff left out — weighs `mass × (h / referenceHeight)³` kilograms, shared by its
   segments by `massShares`, as a human's is (Winter's table 4.1, after Dempster), a segment's
   share split between its parts by their capsules' volumes; a hand or a foot merged by its size
   into its forearm or shank gives that part its share. Its `other` parts — a tail's and a wing's
   too — weigh their capsules' volume at the body's mean density. Any other body — none of its
   parts a human segment's: a dog, a bird, a snake — weighs its capsules' volume at a human's
   density (`mass` per `humanVolume`). A capsule's size thus sets how a segment's share splits between its
   parts and what an `other` part or a creature weighs, never a human body's total nor a
   segment's share.

| Setting                              | Meaning                                                                                                                               | Default                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `minBoneSize`                        | 0 to 10: the size, metres, under which a bone joins its parent (20 cm)                                                                | `0.07`                                                                |
| `minWeldSize`                        | 0 to 10: the size, metres, under which a bone is passed over                                                                          | `0.000001`                                                            |
| `minVertices`                        | Whole 1 to 1000000: the fewest vertices a part holds                                                                                  | `8`                                                                   |
| `vertexWeight`                       | `dominant` or `any`: the bones a vertex counts for                                                                                    | `dominant`                                                            |
| `bodyForAll`                         | Every bone with a vertex makes a part                                                                                                 | `false`                                                               |
| `radiusPercentile`                   | 0.5 to 1: the share of a part's vertices its radius reaches                                                                           | `0.99`                                                                |
| `mass`                               | 0.001 to 100000: the kilograms of a body `referenceHeight` tall                                                                       | `75`                                                                  |
| `boneSnap`                           | 0 to 90: degrees the vertices' principal axis may lie off the bone for a capsule to follow it                                         | `30`                                                                  |
| `axialPercentile`                    | 0.5 to 1: the share of the vertices a capsule's extent along and across its axis covers from each end                                 | `0.99`                                                                |
| `lengthPercentile`                   | 0.5 to 1: the share of the vertices within the radius a capsule's length holds                                                        | `0.9`                                                                 |
| `solePercentile`                     | 0.5 to 1: the share of a foot's vertices above the point its capsule rests on                                                         | `0.99`                                                                |
| `minRadius`                          | 0.0001 to 1: the narrowest capsule, metres                                                                                            | `0.005`                                                               |
| `emptyRadius`                        | 0.01 to 1: a part holding no vertex's radius, a share of its narrowest child's                                                        | `0.5`                                                                 |
| `referenceHeight`                    | 0.01 to 100: the height, metres, `mass` is the mass of                                                                                | `1.8`                                                                 |
| `humanVolume`                        | 0.000001 to 1000: the volume, cubic metres, of a body of `mass` at a human's density                                                  | `0.075`                                                               |
| `massShares`                         | Eight shares 0 to 1, each above 0: trunk, head and neck, upper arm, forearm, hand, thigh, shank, foot                                 | `[0.497, 0.081, 0.028, 0.016, 0.006, 0.1, 0.0465, 0.0145]` (Winter's) |
| `spineLimits` … `hindLegLowerLimits` | Six degrees each, -180 to 180: a role's or a creature hinge's bend, side turn and twist, least then most, each least at most its most | the tables above                                                      |
| `neckShare`                          | Three shares 0 to 1: the neck's of the cervical bend, side turn and twist                                                             | `[0.5, 0.6, 0.5]`                                                     |
| `shoulderCone`                       | Five degrees 0 to 180: raised, forward, up, across, round                                                                             | `[70, 40, 120, 95, 117]`                                              |
| `restMargin`                         | 0 to 10: degrees a rest pose is held inside its limits                                                                                | `1`                                                                   |
| `middleShare`                        | 0 to 0.5: how far, a share of the skeleton's size, an unnamed part may lie off the middle unsided                                     | `0.004` (1 cm across 2.5 m)                                           |
| `shortestBoneShare`                  | 0 to 0.5: the shortest bone leading a capsule and a twist, a share of the skeleton's size                                             | `0.004` (1 cm across 2.5 m)                                           |
| `thighShare`, `upperArmShare`        | 0.05 to 0.95: the share of the leg and of the arm the thigh and the upper arm take                                                    | `0.5`, `0.56`                                                         |
| `footTurn`, `handTurn`               | Degrees, 0 to 90 and 0 to 180: the turn at a foot and at a hand                                                                       | `25`, `45`                                                            |
| `endReach`, `splitReach`             | 0 to 1: the least share along a limb a foot or a hand lies at, and a hand splitting into fingers                                      | `0.7`, `0.5`                                                          |
| `clavicleMidline`, `clavicleLength`  | 0 to 1: the clavicle's most reach across, and its most length, as shares                                                              | `0.5`, `0.5`                                                          |
| `groundedShare`, `legDrop`           | 0 to 1 and 0 to 10: how near the ground a creature's leg reaches, and how far it drops                                                | `0.25`, `0.5`                                                         |
| `groundChains`                       | Whole 2 to 1000: the most chains on the ground at a meeting for two to be legs                                                        | `3`                                                                   |
| `bentAngle`                          | 0 to 45: degrees a creature's limb joint turns at rest to be bent                                                                     | `1`                                                                   |
| `retryBoneSize`                      | 0 to 10: the size, metres, the merge is tried again at                                                                                | `0.01`                                                                |
| `bendAcross`                         | 0 to 1: the least sine between a part's twist and the way it bends for the two to name its bend axis                                  | `0.3`                                                                 |
| `palmFlatness`                       | 1 to 10: how many times as wide as it is thick a hand is at least for its vertices to tell its palm                                   | `1.1`                                                                 |
| `uprightAngle`                       | 0 to 90: degrees a chest may lean off the vertical through the pelvis for a body to stand as a person                                 | `45`                                                                  |

A job naming `ragdoll` as `true`, none or the defaults keeps its cache key; `false` or other settings
change it. Settings that make no body — a segment's share of the mass 0, a joint's least past its
most — are refused by name, as a setting out of its range is.

## Fit at run time

An editor regenerates a ragdoll's bodies with other settings, or adds a body to a bone, by this
very fit, never a second: `--fit-ragdoll` ([Invocation](invocation.md#invocation),
`rust/compiler/build/fitting.rs`) opens and picks the source as a compile does and answers its
`ragdoll`, compiling nothing else; `--fit-ragdoll=[ranks]` makes the bones of those node ranks parts
too (`forced`: never folded by their name, never joined to their parent, kept whatever their size
while they hold a vertex — their own or the bones' that join them —), the merge's retry asking about the other bones alone, in the compiler's
module in a page too ([In a browser](in-a-browser.md#in-a-browser)); the page binds and refits
it: [Ragdolls](../physics/ragdolls-make-and-members.md#ragdolls).
