//! A creature's limbs as rigs draw them, of four to six parts of unequal lengths — a dog's paw and
//! toe under its hind leg, a dewclaw beside them, a scapula above its fore leg; a hoofed leg's long
//! cannon, its pastern and its hoof; a bird's short femur, long tarsus and toe; a digit past a
//! wing's hand —: each hinge on the joint its geometry tells (`hinges.rs`), never shifted by a
//! part's rank nor by how high a leg's lower joints stand, every part past them swinging as an
//! `other` part.
use super::*;

/// A dog's left hind leg from its hip, its femur (20 cm) shorter than its tibia (24): its stifle
/// forward, its hock back, its metatarsus (12) down to its paw, a toe on along the ground.
const PAW_HIND: [[f64; 3]; 6] = [
    [0.08, 0.5, -0.25],
    [0.08, 0.33, -0.15],
    [0.08, 0.14, -0.29],
    [0.08, 0.02, -0.26],
    [0.08, 0.0, -0.22],
    [0.08, 0.0, -0.19],
];
/// A dog's left fore leg of five parts: its scapula from its top behind its shoulder, its humerus
/// (20 cm) back to its elbow, its forearm (21) down to its carpus, its metacarpus (9) forward to
/// its paw, a toe.
const SCAPULA_FORE: [[f64; 3]; 6] = [
    [0.05, 0.68, 0.17],
    [0.08, 0.5, 0.27],
    [0.08, 0.32, 0.19],
    [0.08, 0.11, 0.2],
    [0.08, 0.02, 0.23],
    [0.08, 0.0, 0.28],
];
/// A hoofed creature's left hind leg (a horse's, a deer's) at a dog's size: its femur (18 cm), its
/// tibia (20) back to its hock, its long cannon (13) down to its fetlock, a sixth of the leg high,
/// its pastern (6) forward to its coffin joint, its hoof (4).
const HOOF_HIND: [[f64; 3]; 6] = [
    [0.08, 0.52, -0.25],
    [0.08, 0.36, -0.175],
    [0.08, 0.21, -0.3],
    [0.08, 0.085, -0.285],
    [0.08, 0.035, -0.245],
    [0.08, 0.0, -0.22],
];
/// A hoofed creature's left fore leg: its scapula, its humerus (15 cm) back to its elbow, its
/// forearm (20) and its cannon (14) straight down, its pastern (6) forward, its hoof (4).
const HOOF_FORE: [[f64; 3]; 7] = [
    [0.06, 0.7, 0.17],
    [0.08, 0.54, 0.3],
    [0.08, 0.42, 0.215],
    [0.08, 0.22, 0.215],
    [0.08, 0.085, 0.215],
    [0.08, 0.035, 0.255],
    [0.08, 0.0, 0.28],
];
/// A wading bird's left leg: its short femur (6 cm) forward to its knee, its tibiotarsus (11) back
/// to its ankle, its tarsus (14), longer, down to its toes on the ground; a toe of four phalanges
/// arched forward over its pad, bent back between its second and its third as a knee is, those
/// two nearer one length than its femur and its tibiotarsus.
const TARSUS_LEG: [[f64; 3]; 8] = [
    [0.04, 0.27, -0.05],
    [0.04, 0.245, 0.0],
    [0.04, 0.14, -0.045],
    [0.04, 0.0, -0.02],
    [0.04, 0.006, 0.0],
    [0.04, 0.006, 0.02],
    [0.04, 0.0, 0.032],
    [0.04, 0.0, 0.042],
];
/// A bird's left wing, spread: its humerus 12 cm, its ulna 13, its hand 9, a digit of 5 past it.
const WING_DIGIT: [[f64; 3]; 5] = [
    [0.05, 0.34, 0.1],
    [0.17, 0.34, 0.1],
    [0.3, 0.34, 0.1],
    [0.39, 0.34, 0.1],
    [0.44, 0.34, 0.1],
];

/// A dewclaw on the metatarsus of the hind leg `leg`, on the side `x` gives: its rank.
fn dewclaw(body: &mut Skeleton, leg: &[usize], x: f64) -> usize {
    bone(
        body,
        [[x, 0.06, -0.27], [1.1 * x, 0.04, -0.26]],
        Some(leg[2]),
    )
}

/// The hinges of the limb's parts `limb`, from the body out.
fn hinges_of(hinges: &[Option<Hinge>], limb: &[usize]) -> Vec<Option<Hinge>> {
    limb.iter().map(|&at| hinges[at]).collect()
}

/// A limb's hinges from the body out: none on each of the `above` parts before them (a scapula),
/// its root, its middle and its lower hinge, none on each of the `past` parts after them.
fn three(above: usize, past: usize) -> Vec<Option<Hinge>> {
    let mut all = vec![None; above];
    all.extend([Hinge::Root, Hinge::Middle, Hinge::Lower].map(Some));
    all.resize(above + 3 + past, None);
    all
}

#[test]
fn a_dogs_paws_toes_dewclaws_and_scapulas_shift_no_hinge_and_are_none() {
    let (mut body, limbs) = dog(&PAW_HIND, &SCAPULA_FORE);
    let claws = [
        dewclaw(&mut body, &limbs.hind[0], 0.08),
        dewclaw(&mut body, &limbs.hind[1], -0.08),
    ];
    let Compiled {
        roles,
        rows,
        hinges,
        ..
    } = compiled(body);
    for side in 0..2 {
        let (hind, fore) = (&limbs.hind[side], &limbs.front[side]);
        // Its hip, stifle and hock on its femur, tibia and metatarsus, its paw and toe past them;
        // its shoulder, elbow and carpus on its humerus, forearm and metacarpus — not its scapula,
        // though its carpus bends forward at rest as its elbow does: their bones are no match.
        assert_eq!(
            hinges_of(&hinges, hind),
            three(0, 2),
            "hind leg, side {side}"
        );
        assert_eq!(
            hinges_of(&hinges, fore),
            three(1, 1),
            "fore leg, side {side}"
        );
        assert_eq!(hinges[claws[side]], None, "its dewclaw, side {side}");
        let [hip, stifle, hock] = [0, 1, 2].map(|k| hinge(&rows, hind[k]));
        let [shoulder, elbow, carpus] = [1, 2, 3].map(|k| hinge(&rows, fore[k]));
        // A hip and a shoulder on the femur and the humerus — not the scapula —, swinging wide.
        for (wide, at) in [(hip, "hip"), (shoulder, "shoulder")] {
            let arc = wide.2[1] - wide.2[0];
            assert!(
                !wide.0 && arc > 100f64.to_radians(),
                "a {at}'s arc, side {side}: {wide:?}"
            );
        }
        assert!(
            stifle.0 && hock.0 && elbow.0 && carpus.0,
            "hinges, side {side}"
        );
        assert!(
            stifle.1[2] < 0.0 && carpus.1[2] < 0.0,
            "flexing back, side {side}"
        );
        assert!(
            hock.1[2] > 0.0 && elbow.1[2] > 0.0,
            "flexing forward, side {side}"
        );
        // Its paw, its toe and its dewclaw; its scapula and its fore paw: none of its hinges.
        let none = [
            (hind[3], Role::HindLeg),
            (hind[4], Role::HindLeg),
            (claws[side], Role::HindLeg),
            (fore[0], Role::ForeLeg),
            (fore[4], Role::ForeLeg),
        ];
        for (at, role) in none {
            assert_eq!(roles[at], role, "part {at}");
            assert!(swings_30(&rows[at]), "part {at}: {}", rows[at]["joint"]);
        }
    }
}

#[test]
fn a_hoofed_legs_cannons_pasterns_and_hooves_shift_no_hinge_and_are_none() {
    let (body, limbs) = dog(&HOOF_HIND, &HOOF_FORE);
    let Compiled { rows, hinges, .. } = compiled(body);
    for side in 0..2 {
        let (hind, fore) = (&limbs.hind[side], &limbs.front[side]);
        // Its hock and its carpus atop its cannons, never its fetlocks, though a fetlock stands
        // as low as a paw does and bends forward at rest as an elbow does: the stifle and the
        // elbow are the middles whose bones are near one length, a cannon and a pastern are not.
        assert_eq!(
            hinges_of(&hinges, hind),
            three(0, 2),
            "hind leg, side {side}"
        );
        assert_eq!(
            hinges_of(&hinges, fore),
            three(1, 2),
            "fore leg, side {side}"
        );
        let [stifle, hock] = [1, 2].map(|k| hinge(&rows, hind[k]));
        let [elbow, carpus] = [2, 3].map(|k| hinge(&rows, fore[k]));
        assert!(
            stifle.0 && hock.0 && elbow.0 && carpus.0,
            "hinges, side {side}"
        );
        assert!(
            stifle.1[2] < 0.0 && carpus.1[2] < 0.0,
            "flexing back, side {side}"
        );
        assert!(
            hock.1[2] > 0.0 && elbow.1[2] > 0.0,
            "flexing forward, side {side}"
        );
        // Its pasterns, its hooves and its scapula: none of its hinges.
        for at in [hind[3], hind[4], fore[0], fore[4], fore[5]] {
            assert!(swings_30(&rows[at]), "part {at}: {}", rows[at]["joint"]);
        }
    }
}

#[test]
fn a_birds_toes_and_wing_digits_shift_no_hinge_and_are_none() {
    let (body, limbs) = bird(&TARSUS_LEG, &WING_DIGIT);
    let Compiled {
        roles,
        rows,
        hinges,
        ..
    } = compiled(body);
    for side in 0..2 {
        let (leg, wing) = (&limbs.hind[side], &limbs.front[side]);
        // Its hip, knee and ankle on its short femur, its tibiotarsus and its longer tarsus, never
        // on its toe past where it stands, though it bends as a knee between bones as even; its
        // shoulder, elbow and wrist on its humerus, its ulna and its hand.
        assert_eq!(hinges_of(&hinges, leg), three(0, 4), "leg, side {side}");
        assert_eq!(hinges_of(&hinges, wing), three(0, 1), "wing, side {side}");
        let [knee, ankle] = [1, 2].map(|k| hinge(&rows, leg[k]));
        let [elbow, wrist] = [1, 2].map(|k| hinge(&rows, wing[k]));
        assert!(
            knee.0 && ankle.0 && elbow.0 && wrist.0,
            "hinges, side {side}"
        );
        assert!(
            knee.1[2] < 0.0 && ankle.1[2] > 0.0,
            "its knee back, its ankle forward"
        );
        assert!(
            elbow.1[2] > 0.0 && wrist.1[2] < 0.0,
            "folding forward, then back"
        );
        for (at, role) in [(leg[3], Role::HindLeg), (wing[3], Role::Wing)] {
            assert_eq!(roles[at], role, "part {at}");
            assert!(swings_30(&rows[at]), "part {at}: {}", rows[at]["joint"]);
        }
    }
}
