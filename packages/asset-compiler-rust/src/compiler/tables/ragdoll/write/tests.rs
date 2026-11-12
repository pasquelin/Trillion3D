use super::*;

/// Parts each under the part `parents` names, of the roles `roles`, those off the body's middle on
/// its left: the parts and the body.
fn arm(parents: &[Option<usize>], roles: &[Role]) -> (Vec<Part>, Body) {
    let parts = (parents.iter().zip(roles).enumerate())
        .map(|(bone, (&parent, &role))| Part {
            role,
            side: if role.central() { 0 } else { -1 },
            ..super::super::tests::part((bone, parent), (Vec::new(), [0.0; 3]))
        })
        .collect();
    let body = Body {
        roles: roles.to_vec(),
        sides: roles
            .iter()
            .map(|r| if r.central() { 0 } else { -1 })
            .collect(),
        facing: [0.0, 0.0, 1.0],
        size: 1.0,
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
    let laws = RagdollLaws::default();
    let (split, first) = shares(&parts, &body, &laws);
    assert_eq!(first, [0, 1, 1, 1, 4, 5]);
    assert_eq!(split[1..4], [[1.0; 3], [0.0; 3], [0.0; 3]], "{split:?}");
    // A twist part the forearm hangs from carries the segment on: half the twist each.
    let parents = [None, Some(0), Some(1), Some(2)];
    let (parts, body) = arm(&parents, &[Chest, UpperArm, UpperArm, LowerArm]);
    let (split, _) = shares(&parts, &body, &laws);
    assert_eq!(split[1..3], [[1.0, 1.0, 0.5], [0.0, 0.0, 0.5]], "{split:?}");
}

#[test]
fn a_hand_tells_its_palm_only_past_palm_flatness_as_wide_as_it_is_thick() {
    // A hand along `+X`, 10 cm wide across `+Z` and 7 cm thick across `+Y`: 1.43 times as wide.
    let points = [
        [0.0, 0.035, 0.0],
        [0.0, -0.035, 0.0],
        [0.0, 0.0, 0.05],
        [0.0, 0.0, -0.05],
    ];
    let palm_at = |flatness| palm(&points, ([0.0; 3], [1.0, 0.0, 0.0]), flatness);
    let flatness = RagdollLaws::default().palm_flatness;
    let faces = palm_at(flatness).map(|normal| normal[1].abs());
    assert!(
        faces.is_some_and(|y| y > 0.999),
        "its palm faces +Y: {faces:?}"
    );
    assert_eq!(palm_at(1.5), None, "a hand no flatter than 1.5 tells none");
}

#[test]
fn a_part_bends_about_its_twist_across_its_bend_where_that_is_bend_across_long() {
    // A root spine part twisting 11° aside of its front, the way it bends: `t × D` 0.196 long.
    let rest = Rest {
        role: Role::Spine,
        side: 0,
        twist: unit([0.2, 0.0, 1.0]).expect("a twist"),
        parent: None,
        palm: None,
        share: [1.0; 3],
        twisting: false,
        hinge: None,
    };
    let plane_at = |bend_across: f64| {
        let laws = RagdollLaws {
            bend_across,
            ..Default::default()
        };
        joint(&rest, ([0.0, 0.0, 1.0], [1.0, 0.0, 0.0]), &laws).plane
    };
    // Shorter than the default: the body's left across the twist; at 0.1, `t × D`, straight down.
    let plane = plane_at(RagdollLaws::default().bend_across);
    assert!(plane[0] > 0.9, "{plane:?}");
    let plane = plane_at(0.1);
    assert!(plane[1] < -0.999, "{plane:?}");
}
