use super::*;
use std::convert::identity;

/// A part of role `role` on the side `side` its name says, on a bone of its own of rank `at` named
/// `name`, whose joint stands at `origin`, its vertices' mean at its joint.
fn part(at: usize, name: String, (role, side): (Role, i8), origin: [f64; 3]) -> (Bone, Part) {
    let bone = Bone {
        node: at,
        name,
        parent: None,
        origin,
        axes: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        points: Vec::new(),
    };
    let part = Part {
        bone: at,
        parent: None,
        points: Vec::new(),
        mean: origin,
        forced: false,
        role,
        side,
    };
    (bone, part)
}

/// A part's role, the side its name says, and its joint.
type Joint = ((Role, i8), [f64; 3]);

/// The parts of a body facing `+Z`, its left at `+X`: a pelvis, and on each side an upper arm, a
/// hand and a thigh, their joints mirrored, each left one before its right twin.
fn bare() -> Vec<Joint> {
    let left = [
        (Role::UpperArm, [0.18, 1.48, 0.0]),
        (Role::Hand, [0.72, 1.48, 0.0]),
        (Role::Thigh, [0.1, 0.95, 0.0]),
    ];
    let mut joints = vec![((Role::Pelvis, 0), [0.0, 1.0, 0.0])];
    for (role, [x, y, z]) in left {
        joints.push(((role, -1), [x, y, z]));
        joints.push(((role, 1), [-x, y, z]));
    }
    joints
}

/// The left hand, the fourth part of `bare`, its vertices those of a staff it holds out in front:
/// their mean 30 cm forward of its joint and 40 cm over it.
const STAFF: (usize, [f64; 3]) = (3, [0.75, 1.88, 0.3]);
/// A quiver on the body's left behind and a pouch on its right in front, `other` parts: they
/// twin no segment.
const QUIVER: Joint = ((Role::Other, -1), [0.15, 1.3, -0.15]);
const POUCH: Joint = ((Role::Other, 1), [-0.15, 1.0, 0.12]);

/// The facing of the body of `joints`, each part on a bone of its own named as a rig names a part
/// of its role and side (`upperArm_l`, `pelvis`), its vertices' mean at its joint but where `means`
/// sets it by rank, every joint and mean carried by `turn`.
fn faces(
    joints: &[Joint],
    means: &[(usize, [f64; 3])],
    turn: fn([f64; 3]) -> [f64; 3],
) -> [f64; 3] {
    let named = |&((role, side), _): &Joint| {
        format!("{}{}", role.name(), ["_l", "", "_r"][(side + 1) as usize])
    };
    facing_of(joints.iter().map(named).collect(), joints, means, turn)
}

/// The facing of the body of `named` — each part's bone's name, its role, the side its name says
/// and its joint —, each part on a bone of its own, its vertices' mean at its joint.
fn named_faces(named: &[(&str, Joint)]) -> [f64; 3] {
    let joints: Vec<Joint> = named.iter().map(|&(_, joint)| joint).collect();
    let names = named.iter().map(|&(name, _)| name.to_string()).collect();
    facing_of(names, &joints, &[], identity)
}

/// The facing of the body of `joints`, each part on a bone of its own named by `names`, its
/// vertices' mean at its joint but where `means` sets it by rank, every joint and mean carried by
/// `turn`.
fn facing_of(
    names: Vec<String>,
    joints: &[Joint],
    means: &[(usize, [f64; 3])],
    turn: fn([f64; 3]) -> [f64; 3],
) -> [f64; 3] {
    let named = joints.iter().zip(names).enumerate();
    let (mut bones, mut parts): (Vec<Bone>, Vec<Part>) = named
        .map(|(at, (&(role, origin), name))| part(at, name, role, origin))
        .unzip();
    for &(at, mean) in means {
        parts[at].mean = mean;
    }
    for (bone, made) in bones.iter_mut().zip(parts.iter_mut()) {
        bone.origin = turn(bone.origin);
        made.mean = turn(made.mean);
    }
    let roles: Vec<Role> = parts.iter().map(|p| p.role).collect();
    facing(&bones, &parts, &roles)
}

/// Whether `v` is `want` but for rounding.
fn near(v: [f64; 3], want: [f64; 3]) -> bool {
    (0..3).all(|e| (v[e] - want[e]).abs() < 1e-12)
}

#[test]
fn a_staff_held_in_one_hand_never_turns_the_body() {
    // The bare body, its left hand's vertices those of a staff held out in front: it still faces
    // `+Z`, as its joints say.
    let faced = faces(&bare(), &[STAFF], identity);
    assert!(near(faced, [0.0, 0.0, 1.0]), "faces {faced:?}");
}

#[test]
fn the_sides_joints_turn_the_facing_with_the_body() {
    // The body holding its staff, with a quiver and a pouch, turned a quarter to face `+X`, then
    // mirrored, its left at `-X`, to face `-Z`: its joints turn its facing with it, never the
    // quiver and the pouch, which read as twins would turn it 7°.
    let joints: Vec<Joint> = bare().into_iter().chain([QUIVER, POUCH]).collect();
    let quarter = faces(&joints, &[STAFF], |[x, y, z]| [z, y, -x]);
    assert!(
        near(quarter, [1.0, 0.0, 0.0]),
        "a quarter turned: {quarter:?}"
    );
    let mirrored = faces(&joints, &[STAFF], |[x, y, z]| [-x, y, z]);
    assert!(near(mirrored, [0.0, 0.0, -1.0]), "mirrored: {mirrored:?}");
}

#[test]
fn a_part_with_no_twin_or_other_never_turns_the_body() {
    // The bare body faces exactly as it does with a shield on its left arm, an `other` part, its
    // joint 10 cm forward of the arm's; with a quiver and a pouch. Its left hand kept apart by the
    // staff it holds while its bare right hand joined its forearm, the wrist 5 cm forward, it faces
    // exactly as with both hands joined: the left hand has no twin.
    let bare = bare();
    let with = |more: &[Joint]| {
        let joints: Vec<Joint> = bare.iter().chain(more).copied().collect();
        faces(&joints, &[], identity)
    };
    let alone = faces(&bare, &[], identity);
    let shield: Joint = ((Role::Other, -1), [0.55, 1.48, 0.1]);
    assert_eq!(with(&[shield]), alone, "a shield");
    assert_eq!(with(&[QUIVER, POUCH]), alone, "a quiver and a pouch");
    let without = |hands: &[usize]| -> Vec<Joint> {
        let kept = (bare.iter().enumerate()).filter(|(at, _)| !hands.contains(at));
        kept.map(|(_, &joint)| joint).collect()
    };
    let mut merged = without(&[4]);
    merged[3].1[2] = 0.05;
    let joined = faces(&without(&[3, 4]), &[], identity);
    assert!(
        near(joined, [0.0, 0.0, 1.0]),
        "both hands joined: {joined:?}"
    );
    assert_eq!(
        faces(&merged, &[], identity),
        joined,
        "the right hand alone joined"
    );
}

#[test]
fn a_creature_faces_the_way_its_other_twins_say() {
    // A body of no human role facing `+X`, its left at `-Z`: a root, and on each side a fore and a
    // hind leg, every part `other`, sided by its name. Its `other` twins, which a body whose human
    // twins or feet give a level direction never reads, give this one its own.
    let mut joints = vec![((Role::Other, 0), [0.0, 0.6, 0.0])];
    for x in [0.3, -0.3] {
        joints.push(((Role::Other, -1), [x, 0.5, -0.15]));
        joints.push(((Role::Other, 1), [x, 0.5, 0.15]));
    }
    let faced = faces(&joints, &[], identity);
    assert!(near(faced, [1.0, 0.0, 0.0]), "faces {faced:?}");
}

#[test]
fn a_creature_pairs_its_legs_by_name_whatever_one_side_keeps() {
    // The creature facing `+X`, its bones named, with a left fore paw kept apart after its left
    // fore leg — a prop it grips keeps it, where its right one merged into its leg —: the paw
    // twins nothing, fore twins fore and hind twins hind, and it faces `+X`. Paired by rank, the
    // paw beside the right hind leg turned it 45°.
    let faced = named_faces(&[
        ("root", ((Role::Other, 0), [0.0, 0.6, 0.0])),
        ("fore_l", ((Role::Other, -1), [0.3, 0.5, -0.15])),
        ("fore_paw_l", ((Role::Other, -1), [0.3, 0.1, -0.15])),
        ("fore_r", ((Role::Other, 1), [0.3, 0.5, 0.15])),
        ("hind_l", ((Role::Other, -1), [-0.3, 0.5, -0.15])),
        ("hind_r", ((Role::Other, 1), [-0.3, 0.5, 0.15])),
    ]);
    assert!(near(faced, [1.0, 0.0, 0.0]), "faces {faced:?}");
}

#[test]
fn a_hunched_biped_holding_a_sword_faces_as_its_limbs_say() {
    // A biped hunched forward, which the tree takes for no standing body (every part `other`), its
    // bones numbered down each limb (`arm1_l` its left shoulder, `leg3_r` its right ankle), a sword
    // gripped in its left hand kept apart: the sword twins nothing, each limb's part its mirror,
    // and it faces `+Z`. Paired by rank, the sword took the left ankle's place and turned it 13°.
    let faced = named_faces(&[
        ("hips", ((Role::Other, 0), [0.0, 1.0, 0.0])),
        ("arm1_l", ((Role::Other, -1), [0.18, 1.35, 0.15])),
        ("arm2_l", ((Role::Other, -1), [0.25, 1.1, 0.35])),
        ("arm3_l", ((Role::Other, -1), [0.28, 0.9, 0.45])),
        ("sword_l", ((Role::Other, -1), [0.28, 0.85, 0.5])),
        ("arm1_r", ((Role::Other, 1), [-0.18, 1.35, 0.15])),
        ("arm2_r", ((Role::Other, 1), [-0.25, 1.1, 0.35])),
        ("arm3_r", ((Role::Other, 1), [-0.28, 0.9, 0.45])),
        ("leg1_l", ((Role::Other, -1), [0.1, 0.95, 0.0])),
        ("leg2_l", ((Role::Other, -1), [0.1, 0.5, 0.1])),
        ("leg3_l", ((Role::Other, -1), [0.1, 0.08, 0.0])),
        ("leg1_r", ((Role::Other, 1), [-0.1, 0.95, 0.0])),
        ("leg2_r", ((Role::Other, 1), [-0.1, 0.5, 0.1])),
        ("leg3_r", ((Role::Other, 1), [-0.1, 0.08, 0.0])),
    ]);
    assert!(near(faced, [0.0, 0.0, 1.0]), "faces {faced:?}");
}

#[test]
fn a_one_armed_body_faces_as_its_legs_say() {
    // A body with its right arm alone, which neither its names nor the tree take for a human
    // (every part `other`), the arm hanging a little forward: its legs twin their mirrors, its arm
    // nothing, and it faces `+Z`. Paired by rank, its left leg's thigh, calf and foot twinned the
    // right arm's upper arm, forearm and hand and turned it 12.5°.
    let faced = named_faces(&[
        ("pelvis", ((Role::Other, 0), [0.0, 1.0, 0.0])),
        ("upperarm_r", ((Role::Other, 1), [-0.18, 1.45, 0.0])),
        ("lowerarm_r", ((Role::Other, 1), [-0.2, 1.2, 0.05])),
        ("hand_r", ((Role::Other, 1), [-0.22, 0.95, 0.15])),
        ("thigh_l", ((Role::Other, -1), [0.1, 0.95, 0.0])),
        ("calf_l", ((Role::Other, -1), [0.1, 0.52, 0.0])),
        ("foot_l", ((Role::Other, -1), [0.1, 0.08, 0.0])),
        ("thigh_r", ((Role::Other, 1), [-0.1, 0.95, 0.0])),
        ("calf_r", ((Role::Other, 1), [-0.1, 0.52, 0.0])),
        ("foot_r", ((Role::Other, 1), [-0.1, 0.08, 0.0])),
    ]);
    assert!(near(faced, [0.0, 0.0, 1.0]), "faces {faced:?}");
}

#[test]
fn of_parts_read_alike_the_first_of_each_side_are_twins() {
    // A creature facing `+X`, its legs named alike (`leg_l`, `leg_r`), four on its left and three
    // on its right, its right hind leg merged into its body: the first three of each side twin,
    // its left hind leg nothing, and it faces `+X`.
    let mut named = vec![("body", ((Role::Other, 0), [0.0, 0.6, 0.0]))];
    for x in [0.3, 0.1, -0.1] {
        named.push(("leg_l", ((Role::Other, -1), [x, 0.5, -0.15])));
        named.push(("leg_r", ((Role::Other, 1), [x, 0.5, 0.15])));
    }
    named.push(("leg_l", ((Role::Other, -1), [-0.3, 0.5, -0.15])));
    let faced = named_faces(&named);
    assert!(near(faced, [1.0, 0.0, 0.0]), "faces {faced:?}");
}

#[test]
fn parts_named_alike_twin_only_the_parts_of_their_role() {
    // A body facing `+Z` whose rig names each limb's bones alike (`arm_l`), its roles the tree's:
    // its left forearm a bone asked, kept apart, its right one merged into its upper arm. Its
    // upper arms twin, its hands twin, its left forearm nothing, and it faces `+Z`; paired with no
    // regard to their roles, the left forearm took the left hand's place and turned it 4°.
    let faced = named_faces(&[
        ("hips", ((Role::Pelvis, 0), [0.0, 1.0, 0.0])),
        ("arm_l", ((Role::UpperArm, -1), [0.18, 1.48, 0.0])),
        ("arm_l", ((Role::LowerArm, -1), [0.46, 1.48, 0.05])),
        ("arm_l", ((Role::Hand, -1), [0.72, 1.48, 0.15])),
        ("arm_r", ((Role::UpperArm, 1), [-0.18, 1.48, 0.0])),
        ("arm_r", ((Role::Hand, 1), [-0.72, 1.48, 0.15])),
    ]);
    assert!(near(faced, [0.0, 0.0, 1.0]), "faces {faced:?}");
}
