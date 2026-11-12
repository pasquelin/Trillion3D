use super::*;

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

#[test]
fn a_staff_held_in_one_hand_never_turns_the_body() {
    // A body facing `+Z`: a pelvis, and on each side an upper arm, a hand and a thigh, their joints
    // mirrored, the left ones at `+X`. Its left hand holds a staff out in front: the hand's
    // vertices' mean 30 cm forward of its joint and 40 cm over it. The body still faces `+Z`, as
    // its joints say.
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
    let (mut bones, mut parts) = (Vec::new(), Vec::new());
    for (at, (role, origin)) in joints.into_iter().enumerate() {
        let (bone, made) = part(at, role, origin);
        bones.push(bone);
        parts.push(made);
    }
    // The left hand, the fourth part: its vertices the staff's.
    parts[3].mean = [0.75, 1.88, 0.3];
    let roles: Vec<Role> = parts.iter().map(|p| p.role).collect();
    let [x, y, z] = facing(&bones, &parts, &roles);
    let front = x.abs() < 1e-12 && y.abs() < 1e-12 && (z - 1.0).abs() < 1e-12;
    assert!(front, "faces {:?}", [x, y, z]);
}
