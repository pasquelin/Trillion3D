use super::*;
use std::convert::identity;

/// A part of role `role` on the side `side` its name says, on a bone of its own of rank `at` whose
/// joint stands at `origin`, its vertices' mean at its joint.
fn part(at: usize, (role, side): (Role, i8), origin: [f64; 3]) -> (Bone, Part) {
    let bone = Bone {
        node: at,
        name: String::new(),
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

/// The facing of the body of `joints`, each part on a bone of its own, its vertices' mean at its
/// joint but where `means` sets it by rank, every joint and mean carried by `turn`.
fn faces(
    joints: &[Joint],
    means: &[(usize, [f64; 3])],
    turn: fn([f64; 3]) -> [f64; 3],
) -> [f64; 3] {
    let (mut bones, mut parts): (Vec<Bone>, Vec<Part>) = (joints.iter().enumerate())
        .map(|(at, &(named, origin))| part(at, named, origin))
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
    // hind leg, every part `other`, sided by its name. Its `other` twins, which give a human body
    // no facing, give this one its own.
    let mut joints = vec![((Role::Other, 0), [0.0, 0.6, 0.0])];
    for x in [0.3, -0.3] {
        joints.push(((Role::Other, -1), [x, 0.5, -0.15]));
        joints.push(((Role::Other, 1), [x, 0.5, 0.15]));
    }
    let faced = faces(&joints, &[], identity);
    assert!(near(faced, [1.0, 0.0, 0.0]), "faces {faced:?}");
}
