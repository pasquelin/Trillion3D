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

/// The masses of `BODY`'s parts 1.8 m tall, each a `CAPSULE`, then those of `others`, `other`
/// parts reaching from and to the heights they name.
fn weighed(others: &[(f64, f64)]) -> Vec<f64> {
    let mut parts: Vec<Part> = BODY.iter().map(|_| part(0.0, 1.8)).collect();
    parts.extend(others.iter().map(|&(low, high)| part(low, high)));
    let roles = (BODY.iter().map(|b| b.0)).chain(others.iter().map(|_| Role::Other));
    let roles: Vec<Role> = roles.collect();
    let sides: Vec<i8> = (BODY.iter().map(|b| b.1))
        .chain(others.iter().map(|_| 0))
        .collect();
    masses(&parts, &vec![CAPSULE; parts.len()], (&roles, &sides), 75.0)
}

#[test]
fn a_hand_merged_into_its_forearm_gives_it_its_share() {
    // The left forearm holds its hand: 1.6 % and 0.6 % of the body; the right one its own 1.6 %,
    // the trunk its 49.7 %, nothing spread.
    let masses = weighed(&[]);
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
    // The body 1.8 m tall, a staff of its own to 2.4 m: 75 kg in all, the staff's share of them.
    let total: f64 = weighed(&[(0.5, 2.4)]).iter().sum();
    assert!((total - 75.0).abs() < 1e-9, "{total} kg");
}
