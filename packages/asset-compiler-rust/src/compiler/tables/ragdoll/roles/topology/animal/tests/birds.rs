//! A bird's legs, tail and wings read from its tree, its wings folding on hinges and each a side
//! whole, and a spider's eight legs read as no creature's.
use super::*;

#[test]
fn a_birds_legs_tail_and_wings_are_read_from_its_tree_its_wings_folding_on_hinges() {
    let (body, limbs) = bird(&LEG, &WING);
    let Compiled {
        roles,
        sides,
        facing,
        rows,
        ..
    } = compiled(body);
    assert!(facing[2] > 0.95, "it faces where it goes: {facing:?}");
    assert_eq!(roles[limbs.tail[0]], Role::Tail);
    for (side, s) in [(0, -1), (1, 1)] {
        for &at in &limbs.front[side] {
            assert_eq!((roles[at], sides[at]), (Role::Wing, s), "wing part {at}");
        }
        let [knee, ankle] = [1, 2].map(|k| hinge(&rows, limbs.hind[side][k]));
        assert!(
            knee.1[2] < 0.0 && ankle.1[2] > 0.0,
            "its knee back, its ankle forward"
        );
        let [elbow, wrist] = [1, 2].map(|k| hinge(&rows, limbs.front[side][k]));
        assert!(elbow.0 && wrist.0, "hinges, side {s}");
        assert!(
            elbow.1[2] > 0.0 && wrist.1[2] < 0.0,
            "folding forward, then back, side {s}"
        );
        let folds = [elbow.2[1], wrist.2[1]];
        assert!(
            folds.iter().all(|f| *f > 140f64.to_radians()),
            "folding flat: {folds:?}"
        );
    }
}

#[test]
fn a_wing_whose_first_part_lies_on_the_middle_is_one_side_its_three_hinges_along_it() {
    // Each wing's first part from 2 cm one side of the chest's middle to 2 cm the other, its mean
    // on the middle: the wing is the side its farthest part lies on, whole, its shoulder, elbow
    // and wrist its first three parts — never a second shoulder on its second part.
    let wing = [
        [-0.02, 0.34, 0.1],
        [0.02, 0.34, 0.1],
        [0.3, 0.34, 0.1],
        [0.42, 0.34, 0.1],
    ];
    let (body, limbs) = bird(&LEG, &wing);
    let Compiled {
        roles,
        sides,
        hinges,
        ..
    } = compiled(body);
    for (side, s) in [(0, -1), (1, 1)] {
        let parts = &limbs.front[side];
        let sided = parts
            .iter()
            .all(|&at| (roles[at], sides[at]) == (Role::Wing, s));
        let found: Vec<Option<Hinge>> = parts.iter().map(|&at| hinges[at]).collect();
        let three = [Some(Hinge::Root), Some(Hinge::Middle), Some(Hinge::Lower)];
        assert!(sided && found == three, "side {s}: {found:?}");
    }
}

#[test]
fn a_spider_on_eight_legs_is_no_creature_read_every_part_other() {
    let Compiled { roles, rows, .. } = compiled(spider());
    assert_eq!(rows.len(), 2 + 8 * 3, "every part kept");
    assert!(roles.iter().all(|&r| r == Role::Other), "{roles:?}");
}
