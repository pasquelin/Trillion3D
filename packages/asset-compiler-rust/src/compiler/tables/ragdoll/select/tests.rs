use super::*;

/// `bones` with a bone named `name` under the bone `parent`, its origin `origin`, its vertices
/// `count` points in a line from its origin toward `origin + reach`: its rank.
fn grow(
    bones: &mut Vec<Bone>,
    name: &str,
    (parent, origin): (Option<usize>, [f64; 3]),
    (reach, count): ([f64; 3], usize),
) -> usize {
    let at = bones.len();
    let point = |k: usize| -> [f64; 3] {
        std::array::from_fn(|e| origin[e] + reach[e] * k as f64 / count as f64)
    };
    bones.push(Bone {
        node: at,
        name: name.to_string(),
        parent,
        origin,
        axes: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        points: (0..count).map(point).collect(),
    });
    at
}

#[test]
fn a_creatures_legs_side_by_side_are_each_a_part() {
    // A body and four legs a side hanging from it, `Leg1_L` to `Leg4_R`: nine parts, no leg
    // folded into the body as a foot's helper is.
    let mut bones = Vec::new();
    let body = grow(
        &mut bones,
        "Body",
        (None, [0.0, 1.0, 0.0]),
        ([0.0, 0.0, 0.8], 40),
    );
    for (side, x) in [("L", 0.2), ("R", -0.2)] {
        for k in 1..=4 {
            let at = (Some(body), [x, 1.0, 0.2 * f64::from(k) - 0.1]);
            grow(
                &mut bones,
                &format!("Leg{k}_{side}"),
                at,
                ([x, -0.9, 0.0], 20),
            );
        }
    }
    let parts = select(&mut bones, &RagdollSettings::default(), &[]);
    let legs = parts.iter().filter(|part| part.role == Role::Thigh).count();
    assert_eq!((parts.len(), legs), (9, 8));
}

#[test]
fn a_foots_helper_beside_it_gives_its_vertices_to_the_part_above() {
    // A calf holding a foot and a smaller ankle helper read as a foot: one foot, the helper's
    // vertices the calf's.
    let mut bones = Vec::new();
    let calf = grow(
        &mut bones,
        "calf_l",
        (None, [0.1, 0.5, 0.0]),
        ([0.0, -0.42, 0.0], 30),
    );
    let foot = grow(
        &mut bones,
        "foot_l",
        (Some(calf), [0.1, 0.08, 0.0]),
        ([0.0, -0.05, 0.2], 30),
    );
    let helper = (Some(calf), [0.1, 0.09, 0.0]);
    grow(
        &mut bones,
        "LeftAnkleMechanism",
        helper,
        ([0.0, 0.0, 0.25], 10),
    );
    let parts = select(&mut bones, &RagdollSettings::default(), &[]);
    let held: Vec<(usize, usize)> = parts.iter().map(|p| (p.bone, p.points.len())).collect();
    assert_eq!(held, [(calf, 40), (foot, 30)]);
}
