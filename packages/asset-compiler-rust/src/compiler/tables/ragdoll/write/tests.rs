use super::*;

/// Parts each under the part `parents` names, of the roles `roles`, those off the body's middle on
/// its left: the parts and the body.
fn arm(parents: &[Option<usize>], roles: &[Role]) -> (Vec<Part>, Body) {
    let parts = (parents.iter().zip(roles).enumerate())
        .map(|(bone, (&parent, &role))| Part {
            bone,
            parent,
            points: Vec::new(),
            mean: [0.0; 3],
            forced: false,
            role,
            side: if role.central() { 0 } else { -1 },
        })
        .collect();
    let body = Body {
        roles: roles.to_vec(),
        sides: roles
            .iter()
            .map(|r| if r.central() { 0 } else { -1 })
            .collect(),
        facing: [0.0, 0.0, 1.0],
    };
    (parts, body)
}

#[test]
fn a_twist_part_turns_only_where_its_segment_goes_on_through_it() {
    use Role::*;
    // Unreal's fifth mannequin: the upper arm's twist bone beside the forearm, its corrective read
    // as the upper arm's under it, a pad under the twist bone. The segment goes on through the
    // upper arm alone, which turns its whole twist; the twist part and its corrective are held.
    let parents = [None, Some(0), Some(1), Some(2), Some(2), Some(1)];
    let (parts, body) = arm(
        &parents,
        &[Chest, UpperArm, UpperArm, UpperArm, Other, LowerArm],
    );
    let (split, first) = shares(&parts, &body);
    assert_eq!(first, [0, 1, 1, 1, 4, 5]);
    assert_eq!(split[1..4], [[1.0; 3], [0.0; 3], [0.0; 3]], "{split:?}");
    // A twist part the forearm hangs from carries the segment on: half the twist each.
    let parents = [None, Some(0), Some(1), Some(2)];
    let (parts, body) = arm(&parents, &[Chest, UpperArm, UpperArm, LowerArm]);
    let (split, _) = shares(&parts, &body);
    assert_eq!(split[1..3], [[1.0, 1.0, 0.5], [0.0, 0.0, 0.5]], "{split:?}");
}
