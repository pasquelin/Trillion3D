//! What a job's `ragdoll` settings change in the mannequin's fit, each proven by what it changes:
//! the merge's retry, every bone a part and its twist parts' joints, larger bones only, the bones
//! a vertex counts for, the share of the vertices a radius reaches, and the bones passed over. The
//! mass is proven where the job names it (`fit.rs`).
use super::*;

/// The mannequin's ragdoll with the default settings but those `change` makes, its parts each with
/// its bone's key.
fn tuned(change: impl FnOnce(&mut RagdollSettings)) -> Vec<(String, Value)> {
    let mut settings = RagdollSettings::default();
    change(&mut settings);
    parts_with(&humanoid(Rig::Mannequin), &settings)
}

/// The radius of the part on `key` among `parts`.
fn radius(parts: &[(String, Value)], key: &str) -> f64 {
    let (_, part) = parts.iter().find(|(k, _)| k == key).expect(key);
    part["radius"].as_f64().expect("a radius")
}

#[test]
fn settings_tune_which_bones_make_a_part() {
    let body = humanoid(Rig::Mannequin);
    // No bone as large as the settings ask: the merge is tried again at 1 cm, as Unreal does.
    let at = |min_bone_size| RagdollSettings {
        min_bone_size,
        ..RagdollSettings::default()
    };
    let retried = ragdoll_of(&body, &at(5.0));
    assert!(retried != Value::Null && retried == ragdoll_of(&body, &at(0.01)));
    let defaults = tuned(|_| {}).len();
    // Every bone with a vertex: the twist bones and the second neck bone come back.
    assert_eq!(tuned(|s| s.body_for_all = true).len(), defaults + 5);
    // Larger bones only: the hands and the feet join their limbs.
    assert!(tuned(|s| s.min_bone_size = 0.15).len() < defaults);
}

#[test]
fn a_twist_part_kept_apart_turns_about_its_bone_alone() {
    // Every bone a part: the upper arms' and the thighs' twist parts are held straight on their
    // segment's part above — a degree each way. The mannequin's hang beside the next segment,
    // leaves held fast, the segment's whole twist its first part's; numbered joints' carry it,
    // the twist shared between the two.
    let settings = RagdollSettings {
        body_for_all: true,
        ..RagdollSettings::default()
    };
    for (rig, share) in [(Rig::Mannequin, 0.0), (Rig::Numbered, 0.5)] {
        let parts = parts_with(&humanoid(rig), &settings);
        let joint = |key: &str| parts.iter().find(|(k, _)| k == key).expect(key).1["joint"].clone();
        let read = |joint: &Value, field: &str| joint[field].as_f64().expect(field).to_degrees();
        let span = |joint: &Value| read(joint, "twistMax") - read(joint, "twistMin");
        let segments = [
            ("twistarm_l", "upperarm_l", 160.0),
            ("twistleg_r", "thigh_r", 80.0),
        ];
        for (twist, segment, whole) in segments {
            let (own, first) = (joint(twist), joint(segment));
            let cones = [read(&own, "planeHalfCone"), read(&own, "normalHalfCone")];
            let spans = [span(&own), span(&first)];
            let want = [share, 1.0 - share].map(|s| s * whole);
            let shared = spans.iter().zip(want).all(|(s, w)| (s - w).abs() < 0.01);
            assert!(
                cones.iter().all(|&c| c <= 1.01) && shared,
                "{rig:?} {twist}: {cones:?}°, {spans:?}° for {want:?}°"
            );
            assert!(
                read(&first, "planeHalfCone") > 70.0,
                "{rig:?} {segment}: its own joint"
            );
        }
    }
}

#[test]
fn every_weight_counts_a_shared_vertex_for_each_of_its_bones() {
    // The hand's first ring weighs 0.6 on the hand and 0.4 on the forearm: counted for both, it
    // widens the forearm's farthest vertex from the forearm's own 4 cm to the hand's 4.5.
    let farthest = |any_weight| {
        let parts = tuned(|s| {
            s.any_weight = any_weight;
            s.radius_percentile = 1.0;
        });
        radius(&parts, "lowerarm_l")
    };
    let (dominant, any) = (farthest(false), farthest(true));
    assert!(
        (dominant - 0.04).abs() < 1e-4 && (any - 0.045).abs() < 1e-4,
        "{dominant} m, then {any} m"
    );
}

#[test]
fn a_larger_radius_percentile_widens_the_capsules() {
    let radii = |share| {
        let parts = tuned(|s| s.radius_percentile = share);
        (parts.iter().map(|(key, _)| radius(&parts, key))).collect::<Vec<_>>()
    };
    let (most, all) = (radii(0.9), radii(1.0));
    assert_eq!(most.len(), all.len(), "the same parts");
    assert!(most.iter().zip(&all).all(|(low, high)| high >= low));
    assert!(
        all.iter().sum::<f64>() > most.iter().sum::<f64>(),
        "{most:?} then {all:?}"
    );
}

#[test]
fn a_bone_under_the_weld_size_is_passed_over() {
    // At a bone size of 12.5 cm, the upper arm, 9.9 cm, takes its twist bone, 9.5 cm, and makes a
    // part; under a weld size of 12 cm, neither joins a bone nor makes a part.
    let keeps_the_upper_arm = |min_weld_size| {
        let parts = tuned(|s| {
            s.min_bone_size = 0.125;
            s.min_weld_size = min_weld_size;
        });
        parts.iter().any(|(key, _)| key == "upperarm_l")
    };
    assert!(keeps_the_upper_arm(
        RagdollSettings::default().min_weld_size
    ));
    assert!(!keeps_the_upper_arm(0.12));
}
