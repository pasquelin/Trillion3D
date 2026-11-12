# Ragdoll

A skinned model gets the ragdoll fitted to its skin at compile time: Unreal's Create Physics Asset
(`FPhysicsAssetUtils::CreateFromSkeletalMesh`) run by the compiler. It is written into
[`scene-tables.json`](../format/prepared-scene-tables.md#prepared-scene-tables) as `ragdoll` and read
as `model.skeleton.ragdoll` (`RagdollAsset`, `core/physics/ragdoll/ragdollAsset.ts`): a capsule for
each bone that counts, the swing-twist joint to its parent part, its mass and its role in the body.
`null` for a model with no skin, no body worth one (fewer than two parts), or a job naming
`ragdoll: false` (`rust/compiler/tables/ragdoll.rs`). Each part names its bone by its node's rank
(`bone`) and its name (`boneName`, none for an unnamed node): the runtime binds a part by its bone's
name on any skeleton, as Unreal's body names its bone, a file saved again ranking its nodes anew. Every cost is paid at compile time: one pass
over the skinned vertices, then a few over the bones; the runtime reads it once, O(parts).

1. **The skin at rest.** One skeleton is fitted: the joints of the published skins make trees, each
   joint under the nearest joint above it, and the tree whose skinned meshes hold the most vertices
   is read (the first by depth, then node, of those holding as many), as Unreal fits a skeletal
   mesh's one reference skeleton; each mesh is read once by each skin bending it, however many nodes
   place it, so a crowd costs one model. Each vertex is skinned by the joints' rest poses
   (`Σ wᵢ · world(jointᵢ) · inverseBindᵢ · v`) and counts for the bone of its largest weight
   (`vertexWeight: "any"`: every bone weighting it), as Unreal's `CalcBoneVertInfos`. No published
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
     pole, end, socket, weapon) gives its vertices to its parent.
   - Then Unreal's merge, from the leaves up: a bone whose size — the half diagonal of the box
     around its vertices in its frame, its merged children's sizes added — is under `minBoneSize`,
     or that holds fewer than `minVertices` vertices, joins its parent; one under `minWeldSize` is
     passed over. When no bone is large enough, the merge is tried again at 1 cm, as Unreal does.
     A part named as its parent part is, on its side (a twist bone, a second neck bone), joins it;
     of hands or of feet of one side hanging from one part (a foot and an ankle helper), the one
     holding the most vertices stays, the others give it theirs — a creature's legs side by side
     all stay. `bodyForAll` keeps every bone with a vertex.
   - Several roots are held by the bone above them all, as Unreal forces the root body, its body
     built from its own vertices and those that joined it, even where it had joined its parent.
3. **Roles and sides** (`rust/compiler/tables/ragdoll/roles.rs`). By the names first (Mixamo
   `mixamorig:LeftForeArm`, the mannequin's `lowerarm_l`, Blender `forearm.L`, Character
   Creator, VRM, Biped, Daz); they hold when they name one pelvis, a head, and an upper arm and a
   thigh each side, the chest being the spine part the upper arms hang from. Else the tree
   (`roles/topology.rs`): the pelvis is where three chains or more meet nearest the root; the
   chain reaching highest goes up through the spine to the chest and on through the neck to the
   head, the part past the chain's first holding the most vertices, every part under it the
   head's (a jaw, the eyes, a hat); the pelvis's two chains reaching lowest are the legs, the
   chest's two reaching farthest across the arms. A limb is cut by its segments' lengths, never by
   its parts' ranks, so a twist part shifts nothing: an arm's first part is a clavicle (`other`)
   when shorter than half the rest and its joint lies, across the chest's axis toward the
   shoulder, under half as far as the next's (a clavicle drawn from the sternum lies in front of
   the axis); a leg's foot is its first part past the second turned 25° or more off the vertical
   at least 0.7 of the way along it (past a bent knee), an arm's hand its first part past the
   second where the chain turns 45° or more (a prop held) at least 0.7 of the way to its last
   joint (past a bent elbow) or splits into fingers past half the way (past the elbow), else its
   first part 0.7 of the way to its fingertips (a finger in line with its hand), else its last;
   the knee or the elbow is the joint nearest the share of the way a human's thigh or upper arm
   takes (Drillis and Contini: half the leg, 0.56 of the arm); every part under a foot or a hand
   is the foot's or the hand's. Known misses of the tree alone, which named rigs never reach: a
   forearm part within about 2 cm of the wrist, or a long prop held in line (a whip, a chain),
   can become the hand; a rig with no neck part whose head holds a jaw, an eye or a hat kept
   apart makes that part the head and the head a neck; a hat holding more vertices than the head
   is the head; a neck part past the first holding more than the head (a hood, a scarf, a
   creature's long neck) is the head, the head joining it. Human roles only for a body
   standing as one — a head, two thighs and two upper arms, each segment counted once however many
   parts it holds, and a chest higher above the pelvis than it lies beside it —: a dog, a spider
   or a body lying down is no human, every part `other`. The parts of a segment after its first
   then join it (`bodyForAll` or a bone asked keeps them: a twist part or a second neck part with
   its segment's role, a jaw under a head, a finger or a prop under a hand `other`). A part off
   the middle takes the side its name says, else the side its rest position lies on across the
   model's facing (glTF faces `+Z`, its left `+X`). The joints of the named sides' twins give it —
   each part beside the part of its role on the other side whose bone's name reads the same once
   its side's word is taken out (`calf_l`, `calf_r`; numbers kept, the first of a side beside the
   first of the other where several read alike), a part with no twin and every `other` part left
   out, never their skin, so a staff held in one hand, a shield on one arm, a hand merged into its
   forearm on one side alone or a paw one side keeps turns nothing —, else the feet, else, where
   neither gives a level direction (a creature, every part `other`; a human whose twins' joints
   coincide or stand one over the other, with no foot pointing level), the twins with the `other`
   parts among them, else `+Z`.
4. **Capsules**, in the bone's frame at rest, its scale left out, in metres: along the bone toward its
   child where the vertices' principal axis lies within 30° of it, else that principal axis; radius
   the `radiusPercentile` share of the vertices' distances to the axis; centred on their extent
   along it (first to ninety-ninth percentile); its cylinder as long as the same share of the
   vertices within the radius needs to lie in it, so a rounded head or a tapered end ends near the
   skin.
5. **Joints** at the bone's origin (`rust/compiler/tables/ragdoll/joints.rs`), twisting along the
   bone (toward its child's joint; at a chain's end toward the mean of its vertices, the bone's
   direction as its skin gives it, where Unreal twists about the bone's own axis, which a glTF bone's
   frame does not give). Their limits are a human's ranges of motion (AAOS, Kapandji;
   `anatomy.rs`), in degrees, measured from the joint's anatomical neutral — standing straight, arms
   along the body —, never from the pose the model rests in, so a T-pose, an A-pose or a model drawn
   with its knees bent gets the same joints:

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

   A bend turns the part toward its direction (flexion), a sideways turn outward on both sides
   (abduction), a twist the front — a foot's sole — toward the middle (internal rotation,
   inversion); the spine's and the chest's parts share the thoracolumbar range, the neck and the
   head the cervical one. The swing cone is centred on the range's middle (`planeCentre`,
   `normalCentre`: a knee's 143° is a cone of 71.5° whose middle is 68.5° into its bend), its twist
   counted from that middle; the rest pose is held a degree inside (a model drawn past the human
   range keeps its rest), a bend measured near the pole it turns about — a T-pose arm — weighing by
   the arc it makes, so rounding in a T-pose never widens a shoulder; the rest is held as Jolt
   tests a swing (the ellipse of the half cones' half sines); each cone ends within a half turn of
   the rest, its middle moved toward the rest where a human cone about its own middle would pass
   it. The shoulder's flexion and abduction each span more than a half turn, so its swing is no
   box's but a cone fixed in the trunk about the arm raised 70° in a plane 40° forward of the
   frontal plane (the scapular plane, the joint's resting position): an ellipse of 120° toward
   overhead and hanging and 95° across, its plane axis turned about the arm so the ellipse stays
   the same in the trunk however the arm rests — overhead, forward, out, hanging, 50° of
   extension, the hand behind the back, on the other shoulder and behind the head within it; 60°
   of extension, the arm 60° behind the frontal plane or 50° past forward across the chest at the
   shoulder's height, straight back and back-and-up out of it (AAOS: extension 50 to 60,
   horizontal abduction 45, horizontal adduction 130). An arm resting within some 13° of hanging
   lies along the ellipse's long axis, which would end more than a half turn from it: it gets a
   circle of 117° every way, which also leaves it 70° of extension, 79° behind the frontal plane
   and 159° across. Its twist, 70° in and 90° out, is counted from the arm held straight out to
   its side (AAOS's posture), the rest carried there by the shortest arc, so a hanging, an
   A-posed and a T-posed arm turn alike. A twist part kept apart is held straight on its
   segment's part above, a degree each way; the segment's twist is shared between its first part
   and the twist parts it goes on through (the next segment hangs from them), any other (the
   mannequin's, beside the next segment, its correctives and pads under it) held fast. Every
   angle is fdlibm's: the same bytes natively and in the compiler's WebAssembly module.

6. **Masses** (`mass.rs`). A human body `h` metres tall weighs `mass × (h / 1.8)³` kilograms, its
   height read from its skeleton, never its skin: the span in space from its shoulders' joints to
   its ankles' (its knees' or hips' where the skeleton names no foot or no shank) over the share
   of a human's height between them (Drillis and Contini: shoulder 0.818, hip 0.530, knee 0.285,
   ankle 0.039), standing or lying, in a T- or an A-pose — so a hat, hair or a prop held, which
   the head or the hand holds, never makes it heavier. A joint is its parts', else that of the
   bones whose names say so, joined into a part or not: a coarse `minBoneSize` folding the arms
   into the chest leaves the height as it was. A skeleton naming no shoulder or no leg is measured
   by its skin, its human parts' extent along `+Y`. It is shared by its segments as a
   human's is (Winter's table 4.1, after Dempster: head and neck 8.1 %, trunk 49.7 %, upper arm
   2.8 %, forearm 1.6 %, hand 0.6 %, thigh 10 %, shank 4.65 %, foot 1.45 %), a segment's share
   split between its parts by their capsules' volumes; a hand or a foot merged by its size into
   its forearm or shank gives that part its share. Its `other` parts weigh their capsules' volume
   at the body's mean density, its human volume read from the segments that hold their own skin
   alone — the trunk and the limbs but a head, a hand or a foot, and but a segment holding the
   one below it the body lacks (a forearm its merged hand) —, so a hat worn or a staff held never
   makes them lighter. Any
   other body — a dog, a snake — weighs its capsules' volume at a human's density (`mass` per
   0.075 m³), as Unreal weighs a body by its volume at its material's density.

| Setting            | Meaning                                                                                        | Default    |
| ------------------ | ---------------------------------------------------------------------------------------------- | ---------- |
| `minBoneSize`      | 0 to 10: the size, metres, under which a bone joins its parent (Unreal's `MinBoneSize`, 20 cm) | `0.07`     |
| `minWeldSize`      | 0 to 10: the size, metres, under which a bone is passed over (`MinWeldSize`)                   | `0.000001` |
| `minVertices`      | Whole 1 to 1000000: the fewest vertices a part holds                                           | `8`        |
| `vertexWeight`     | `dominant` or `any`: the bones a vertex counts for (`VertWeight`)                              | `dominant` |
| `bodyForAll`       | Every bone with a vertex makes a part (`bBodyForAll`)                                          | `false`    |
| `radiusPercentile` | 0.5 to 1: the share of a part's vertices its radius reaches                                    | `0.9`      |
| `mass`             | 0.001 to 100000: the kilograms of a body 1.8 m tall                                            | `75`       |

A job naming `ragdoll` as `true`, none or the defaults keeps its cache key; `false` or other settings
change it.

## Fit at run time

The Physics Asset editor regenerates its bodies with other settings, or adds a body to a bone, by
this very fit, never a second: `--fit-ragdoll` ([Invocation](invocation.md#invocation),
`rust/compiler/build/fitting.rs`) opens and picks the source as a compile does and answers its
`ragdoll`, compiling nothing else; `--fit-ragdoll=[ranks]` makes the bones of those node ranks parts
too (`forced`: never folded by their name, never joined to their parent, kept whatever their size
while they hold a vertex — their own or the bones' that join them —, as Unreal's `MakeNewBody` with
`bIncludeChildBones`), the merge's retry asking about the other bones alone. In the page,
`await ragdoll.refit(model, { source, ragdoll })` runs it in the compiler's module
([In a browser](in-a-browser.md#in-a-browser)) and checks the bones against the model;
`await ragdoll.fitPart(model, bone, { source, asset })` takes the part on `bone`, its `parent`
ranked in `asset` ([Ragdolls](../PHYSICS.md#ragdolls)).
