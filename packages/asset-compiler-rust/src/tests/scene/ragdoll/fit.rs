//! The fit a host asks at run time (`--fit-ragdoll`, `compiler/build/fitting.rs`): the compile's
//! ragdoll exactly, read from the same source with the same settings; a bone it is asked to make a
//! part (`forced`) made one, whatever its name or its size, the other parts as the compile makes
//! them — Unreal's Physics Asset editor regenerating its bodies, or adding one to a bone.
use super::compiled::{compiled, same};
use super::fitted::TALL;
use super::*;
use crate::compiler::tables::ragdoll::fitted_table;
use std::collections::BTreeSet;

/// The fit of the humanoid `rig` names, written as a source, its job's `ragdoll` `job`.
fn fit(rig: Rig, job: Option<Value>) -> Value {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    options.ragdoll = crate::RagdollOptions::read(job.as_ref());
    let body = humanoid(rig);
    fs::write(options.source.join("mesh.bin"), &body.bin).expect("write bin");
    write_gltf(&options, &body.gltf, Some(&body.bin));
    let answer = crate::fit_ragdoll(&options, &[], |_| {}).expect("a fit");
    fs::remove_dir_all(root).expect("cleanup");
    assert_eq!(answer["status"], json!("ready"));
    answer["ragdoll"].clone()
}

/// The ragdoll of `body` with `settings`, its mesh published, the bones of the nodes `forced` made
/// parts too.
fn fitted(body: &Humanoid, settings: &RagdollSettings, forced: &[usize]) -> Value {
    let (published, world) = (BTreeMap::from([(0, 0)]), worlds(body));
    let placed = (&published, world.as_slice());
    fitted_table((&body.gltf, &body.bin), placed, Some(settings), forced).expect("a fit")
}

/// The ragdoll of `body` with the default settings, the bones of `forced`'s keys made parts too.
fn forced(body: &Humanoid, forced: &[&str]) -> Value {
    let nodes: Vec<usize> = forced.iter().map(|key| body.nodes[*key]).collect();
    fitted(body, &RagdollSettings::default(), &nodes)
}

/// The bones of `ragdoll`'s parts, by node.
fn bones(ragdoll: &Value) -> BTreeSet<u64> {
    (ragdoll["parts"].as_array().expect("parts").iter())
        .map(|part| part["bone"].as_u64().expect("a bone"))
        .collect()
}

#[test]
fn the_fit_a_host_asks_is_the_ragdoll_its_compile_publishes() {
    // The job's settings reach both: every bone with a vertex a part — the mannequin's 18, its
    // second neck bone and its 4 twist bones —, and a body 1.797 m tall by its skeleton
    // (`fitted::TALL`) weighing `mass × (1.797 / 1.8)³`.
    let every = json!({"bodyForAll": true, "mass": 60});
    for (rig, job, (parts, mass)) in [
        (Rig::Namespaced, None, (None, 75.0)),
        (Rig::Mannequin, Some(every), (Some(23), 60.0)),
    ] {
        let published = compiled(rig, job.clone())["ragdoll"].clone();
        assert!(published != Value::Null, "{rig:?}: a ragdoll published");
        assert!(
            same(&fit(rig, job), &published),
            "{rig:?}: the fit is the compile's"
        );
        let made = published["parts"].as_array().expect("parts");
        assert!(parts.is_none_or(|parts| made.len() == parts), "{rig:?}");
        let total: f64 = (made.iter())
            .map(|part| part["mass"].as_f64().expect("a mass"))
            .sum();
        let human = mass * (TALL / 1.8).powi(3);
        assert!((total - human).abs() < 0.05, "{rig:?}: {total} kg");
    }
    assert_eq!(
        fit(Rig::Plain, Some(json!(false))),
        Value::Null,
        "a job asking none"
    );
}

#[test]
fn a_bone_asked_is_made_a_part_the_others_as_the_compile_makes_them() {
    let body = humanoid(Rig::Mannequin);
    let compiled = ragdoll_of(&body, &RagdollSettings::default());
    assert!(
        same(&forced(&body, &[]), &compiled),
        "none asked: the compile's"
    );
    // A twist bone joins its upper arm, a finger gives its vertices to its hand: asked, each is a
    // part of its own, under the part above it.
    for key in ["twistarm_l", "index1_l"] {
        let node = body.nodes[key] as u64;
        assert!(
            !bones(&compiled).contains(&node),
            "{key} is no part of the compile's"
        );
        let fitted = forced(&body, &[key]);
        let mut others = bones(&fitted);
        assert!(others.remove(&node), "{key} made a part");
        // The bones it holds the vertices of are no longer another's: a part may join its own.
        assert!(
            others.is_subset(&bones(&compiled)),
            "{key}: no other part made"
        );
        let parts = fitted["parts"].as_array().expect("parts");
        let at = parts
            .iter()
            .position(|p| p["bone"] == json!(node))
            .expect("its part");
        let parent = parts[at]["parent"].as_u64().expect("a parent") as usize;
        assert!(parent < at, "{key} hangs from a part before it");
        assert!(parts[at]["radius"].as_f64().expect("a radius") > 0.0);
    }
    // A node no vertex weighs on, the skin's root above the body, makes no part of its own.
    let root = forced(&body, &["root"]);
    assert_eq!(
        bones(&root),
        bones(&compiled),
        "a bone holding no vertex: the compile's parts"
    );
}

#[test]
fn a_bone_asked_leaves_the_merge_retry_as_the_compile_tries_it() {
    let body = humanoid(Rig::Mannequin);
    let finger = [body.nodes["index1_l"]];
    let fit = |min_bone_size| {
        let settings = RagdollSettings {
            min_bone_size,
            ..RagdollSettings::default()
        };
        fitted(&body, &settings, &finger)
    };
    // No bone as large as 5 m: the merge is tried again at 1 cm, the finger asked counting for
    // no bone large enough.
    let retried = fit(5.0);
    assert!(retried != Value::Null && same(&retried, &fit(0.01)));
}
