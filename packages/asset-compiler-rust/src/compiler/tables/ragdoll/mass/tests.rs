use super::*;

/// A part whose vertices reach from `low` to `high` along the model's up.
fn part(low: f64, high: f64) -> Part {
    Part {
        bone: 0,
        parent: None,
        points: vec![[0.0, low, 0.0], [0.0, high, 0.0]],
        mean: [0.0, (low + high) / 2.0, 0.0],
        forced: false,
        role: Role::Other,
        side: 0,
    }
}

/// A capsule 30 cm long, 10 cm wide.
const CAPSULE: Capsule = Capsule {
    center: [0.0; 3],
    axis: [0.0, 1.0, 0.0],
    radius: 0.05,
    half_height: 0.1,
};

/// A body's parts, by role and side: a trunk, a head, each side an upper arm, a forearm, a thigh,
/// a calf and a foot, and the right hand alone — the left one merged into its forearm.
const BODY: [(Role, i8); 13] = [
    (Role::Pelvis, 0),
    (Role::Head, 0),
    (Role::UpperArm, -1),
    (Role::LowerArm, -1),
    (Role::UpperArm, 1),
    (Role::LowerArm, 1),
    (Role::Hand, 1),
    (Role::Thigh, -1),
    (Role::Calf, -1),
    (Role::Foot, -1),
    (Role::Thigh, 1),
    (Role::Calf, 1),
    (Role::Foot, 1),
];

/// Where a human `tall` metres tall has the joint of a part of role `role` on side `side`: an
/// upper arm's at the shoulder, a calf's at the knee, a foot's at the ankle (`SHOULDER`, `LEG`),
/// any other's at mid-height.
fn joint((role, side): (Role, i8), tall: f64) -> [f64; 3] {
    let share = match role {
        Role::UpperArm => SHOULDER,
        Role::Calf => LEG[1].1,
        Role::Foot => LEG[0].1,
        _ => 0.5,
    };
    [f64::from(side) * 0.2, share * tall, 0.0]
}

/// A bone named `name`, its joint at `origin`, under no bone.
fn named(name: &str, origin: [f64; 3]) -> Bone {
    Bone {
        node: 0,
        name: name.to_string(),
        parent: None,
        origin,
        axes: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        points: Vec::new(),
    }
}

/// A bone whose name says nothing, its joint at `origin`.
fn bone(origin: [f64; 3]) -> Bone {
    named("", origin)
}

/// The masses of `parts`, of the roles and sides `body` gives them, each a `CAPSULE` on the bone
/// of its rank in `bones` (those past them joined into a part).
fn weigh(mut parts: Vec<Part>, bones: &[Bone], body: &[(Role, i8)]) -> Vec<f64> {
    for (at, part) in parts.iter_mut().enumerate() {
        part.bone = at;
    }
    let roles: Vec<Role> = body.iter().map(|b| b.0).collect();
    let sides: Vec<i8> = body.iter().map(|b| b.1).collect();
    let capsules = vec![CAPSULE; parts.len()];
    masses((&parts, bones), &capsules, (&roles, &sides), 75.0)
}

/// The masses of `body`'s parts, their joints where a human `tall` metres tall has them, each a
/// `CAPSULE`, its vertices from the ground to 1.8 m but those `worn` raises — by rank, the height
/// they reach —, then those of `others`, `other` parts reaching from and to the heights they name.
fn weighed(
    (body, tall): (&[(Role, i8)], f64),
    worn: &[(usize, f64)],
    others: &[(f64, f64)],
) -> Vec<f64> {
    let mut parts: Vec<Part> = body.iter().map(|_| part(0.0, 1.8)).collect();
    worn.iter()
        .for_each(|&(at, high)| parts[at] = part(0.0, high));
    parts.extend(others.iter().map(|&(low, high)| part(low, high)));
    let joints = (body.iter().map(|&b| joint(b, tall))).chain(others.iter().map(|_| [0.0; 3]));
    let bones: Vec<Bone> = joints.map(bone).collect();
    let all: Vec<(Role, i8)> = (body.iter().copied())
        .chain(others.iter().map(|_| (Role::Other, 0)))
        .collect();
    weigh(parts, &bones, &all)
}

/// The body `BODY` without its upper arms' parts — a coarse fit folding them into the chest —,
/// its joints where a human `tall` metres tall has them, its vertices from the ground to `skin`.
fn armless(tall: f64, skin: f64) -> (Vec<Part>, Vec<Bone>, Vec<(Role, i8)>) {
    let body: Vec<(Role, i8)> = (BODY.iter().copied())
        .filter(|b| b.0 != Role::UpperArm)
        .collect();
    let parts = body.iter().map(|_| part(0.0, skin)).collect();
    let bones = body.iter().map(|&b| bone(joint(b, tall))).collect();
    (parts, bones, body)
}

/// The total of `masses`, against 75 kg × (`tall` / 1.8)³, the mass of a body `tall` metres tall.
fn weighs_as_tall(masses: &[f64], tall: f64) -> bool {
    let total: f64 = masses.iter().sum();
    (total - 75.0 * (tall / 1.8).powi(3)).abs() < 1e-9
}

#[test]
fn a_hand_merged_into_its_forearm_gives_it_its_share() {
    // The left forearm holds its hand: 1.6 % and 0.6 % of the body; the right one its own 1.6 %,
    // the trunk its 49.7 %, nothing spread.
    let masses = weighed((&BODY, 1.8), &[], &[]);
    let share = |at: usize| masses[at] / 75.0;
    let shares = [share(0), share(3), share(5), share(6)];
    let want = [0.497, 0.022, 0.016, 0.006];
    assert!(
        shares.iter().zip(want).all(|(s, w)| (s - w).abs() < 1e-9),
        "{shares:?}"
    );
}

#[test]
fn a_hat_or_a_staff_never_makes_the_body_taller() {
    // The body 1.8 m tall: its head's vertices up a top hat to 2.2 m and its right hand's up a
    // staff held to 2.4 m weigh it as bare; a staff of its own to 2.4 m, 75 kg in all, the staff's
    // share of them.
    let bare = weighed((&BODY, 1.8), &[], &[]);
    assert_eq!(weighed((&BODY, 1.8), &[(1, 2.2), (6, 2.4)], &[]), bare);
    let total: f64 = weighed((&BODY, 1.8), &[], &[(0.5, 2.4)]).iter().sum();
    assert!((total - 75.0).abs() < 1e-9, "{total} kg");
}

/// Each part of `BODY`'s share of the body, its left forearm's with its merged hand's.
const PROPORTIONS: [f64; 13] = [
    0.497, 0.081, 0.028, 0.022, 0.028, 0.016, 0.006, 0.1, 0.0465, 0.0145, 0.1, 0.0465, 0.0145,
];

#[test]
fn a_staff_held_never_makes_an_other_part_lighter() {
    // `BODY` 1.8 m tall, each part a ball of its share of a human's 0.075 m³, and a backpack of its
    // own, an `other` part: the backpack weighs 75 kg over the body's volume and its own, its
    // share. Its right hand's capsule swollen 1.4 m long up a staff it holds, or its left
    // forearm's, which holds its merged hand: the body's density is read from the segments that
    // hold only their own skin, which the swollen one is not, so every other part keeps its bits;
    // the swollen part's own mass, `X · v / v` with v its volume (`masses`), its two roundings.
    let body: Vec<(Role, i8)> = BODY.iter().copied().chain([(Role::Other, 0)]).collect();
    let roles: Vec<Role> = body.iter().map(|b| b.0).collect();
    let sides: Vec<i8> = body.iter().map(|b| b.1).collect();
    let parts: Vec<Part> = (0..body.len())
        .map(|at| Part {
            bone: at,
            ..part(0.0, 1.8)
        })
        .collect();
    let bones: Vec<Bone> = (BODY.iter().map(|&b| bone(joint(b, 1.8))))
        .chain([bone([0.0; 3])])
        .collect();
    let ball = |volume: f64| Capsule {
        radius: (0.75 * volume / std::f64::consts::PI).cbrt(),
        half_height: 0.0,
        ..CAPSULE
    };
    let mut capsules: Vec<Capsule> = PROPORTIONS.iter().map(|s| ball(s * HUMAN_VOLUME)).collect();
    capsules.push(CAPSULE);
    let masses_of =
        |capsules: &[Capsule]| masses((&parts, &bones), capsules, (&roles, &sides), 75.0);
    let bare = masses_of(&capsules);
    let backpack = CAPSULE.volume();
    let want = 75.0 * backpack / (HUMAN_VOLUME + backpack);
    assert!(
        (bare[13] - want).abs() < 1e-9,
        "the backpack weighs {} kg",
        bare[13]
    );
    for at in [6, 3] {
        let mut held = capsules.clone();
        held[at].half_height = 0.7;
        let (mut held, mut kept) = (masses_of(&held), bare.clone());
        let (swollen, was) = (held.remove(at), kept.remove(at));
        assert_eq!(held, kept, "rank {at} swollen: every other part");
        assert!(
            (swollen - was).abs() <= 4.0 * f64::EPSILON * was,
            "the part of rank {at} swollen weighs {swollen}, bare {was}"
        );
    }
}

#[test]
fn the_density_is_read_from_every_segment_holding_its_own_skin() {
    // `BODY` 1.8 m tall, every part a `CAPSULE` of volume V, and a backpack: the trunk, the upper
    // arms, the right forearm, the thighs and the calves hold their own skin alone, eight parts of
    // 0.862 of the body, a human of 8 V / 0.862; the backpack weighs 75 kg × V over that and its
    // own, 7.3 kg. The trunk alone would give a human of V / 0.497, and the backpack 24.9 kg.
    let backpack = weighed((&BODY, 1.8), &[], &[(0.0, 1.8)])[13];
    let want = 75.0 / (8.0 / 0.862 + 1.0);
    assert!((backpack - want).abs() < 1e-9, "{backpack} kg");
}

#[test]
fn the_height_is_the_skeletons_to_the_knees_where_it_names_no_foot() {
    // A skeleton 1.6 m tall, its vertices still to 1.8 m: 75 × (1.6 / 1.8)³ kg, read from its
    // shoulders to its ankles, or to its knees where neither a part nor a bone is a foot.
    let footless: Vec<(Role, i8)> = (BODY.iter().copied())
        .filter(|b| b.0 != Role::Foot)
        .collect();
    for body in [&BODY[..], &footless[..]] {
        let masses = weighed((body, 1.6), &[], &[]);
        assert!(
            weighs_as_tall(&masses, 1.6),
            "{} parts: {masses:?}",
            body.len()
        );
    }
}

#[test]
fn a_twist_part_kept_apart_leaves_the_shoulders_where_they_stand() {
    // The left upper arm's twist part kept apart under it, an A-posed arm's, its joint 30 cm
    // lower and farther out: the height is read at the segments' first parts, the body still
    // 1.8 m and 75 kg.
    let mut parts: Vec<Part> = BODY.iter().map(|_| part(0.0, 1.8)).collect();
    parts.push(Part {
        parent: Some(2),
        ..part(0.0, 1.8)
    });
    let mut bones: Vec<Bone> = BODY.iter().map(|&b| bone(joint(b, 1.8))).collect();
    bones.push(bone([-0.5, SHOULDER * 1.8 - 0.3, 0.0]));
    let body: Vec<(Role, i8)> = (BODY.iter().copied())
        .chain([(Role::UpperArm, -1)])
        .collect();
    assert!(weighs_as_tall(&weigh(parts, &bones, &body), 1.8));
}

#[test]
fn upper_arms_folded_into_the_chest_leave_the_shoulders_where_the_skeleton_holds_them() {
    // A coarse fit folded both upper arms into the chest: no part of theirs, their bones still
    // named and standing at the shoulders of a body 1.5 m tall, its skin to 1.8 m. Read from the
    // bones: 75 × (1.5 / 1.8)³ kg, never the 75 kg of a body 1.8 m tall.
    let (parts, mut bones, body) = armless(1.5, 1.8);
    for (name, side) in [("upperarm_l", -1), ("upperarm_r", 1)] {
        bones.push(named(name, joint((Role::UpperArm, side), 1.5)));
    }
    assert!(weighs_as_tall(&weigh(parts, &bones, &body), 1.5));
}

#[test]
fn a_skeleton_naming_no_shoulder_is_measured_by_its_skin() {
    // No part nor bone of an upper arm, the skin of a body 1.5 m tall: 75 × (1.5 / 1.8)³ kg, never
    // the 75 kg of a body 1.8 m tall.
    let (parts, bones, body) = armless(1.8, 1.5);
    assert!(weighs_as_tall(&weigh(parts, &bones, &body), 1.5));
}

#[test]
fn a_staff_of_its_own_never_makes_a_skin_measured_body_taller() {
    // No part nor bone of an upper arm, the skin of a body 1.5 m tall, and a staff of its own, an
    // `other` part, from 0.5 m to 2.2 m: 75 × (1.5 / 1.8)³ kg in all, the staff's share of them,
    // never the mass of a body 2.2 m tall.
    let (mut parts, mut bones, mut body) = armless(1.8, 1.5);
    parts.push(part(0.5, 2.2));
    bones.push(bone([0.0; 3]));
    body.push((Role::Other, 0));
    assert!(weighs_as_tall(&weigh(parts, &bones, &body), 1.5));
}

#[test]
fn a_skin_of_no_height_weighs_as_the_reference_height() {
    // No part nor bone of an upper arm, every vertex on the ground: no height to read, the body
    // weighs as one 1.8 m tall, 75 kg.
    let (parts, bones, body) = armless(1.8, 0.0);
    assert!(weighs_as_tall(&weigh(parts, &bones, &body), 1.8));
}

#[test]
fn a_body_lying_weighs_as_standing() {
    // The body 1.6 m tall resting along the model's depth, its skin with it: its shoulders 1.6 m ×
    // 0.779 from its ankles in space, though at one height.
    let lying = |[x, y, _]: [f64; 3]| [x, 0.1, y];
    let parts: Vec<Part> = (BODY.iter())
        .map(|_| Part {
            points: vec![[0.0, 0.1, 0.0], [0.0, 0.1, 1.6]],
            ..part(0.0, 0.0)
        })
        .collect();
    let bones: Vec<Bone> = BODY.iter().map(|&b| bone(lying(joint(b, 1.6)))).collect();
    assert!(weighs_as_tall(&weigh(parts, &bones, &BODY), 1.6));
}
