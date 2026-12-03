//! How a job's object settings read, and the HLOD settings read alone against the full settings.
use super::*;
use serde_json::json;

// Behaviour: every switch of an object reads by the one reader of the job's maps: one that is
// no boolean is refused by name, saying what it takes and what it got.
#[test]
fn a_switch_that_is_no_boolean_is_refused_by_name_with_what_it_takes() {
    for key in [SPATIALLY_LOADED_SETTING, FAR_FIELD_SETTING] {
        let refusal = ObjectSettings::read(Some(&json!({ key: "yes" }))).expect_err(key);
        assert_eq!(
            refusal,
            format!("objectSettings.{key} must be true or false, got \"yes\""),
        );
    }
    let looping = json!({ SKINNED_INSTANCE_SETTING: {"looping": 3} });
    let refusal = ObjectSettings::read(Some(&looping)).expect_err("looping");
    assert!(
        refusal.ends_with("skinnedInstance.looping must be true or false, got 3"),
        "{refusal}"
    );
}

// Behaviour: the HLOD settings read alone are the full settings' — the first rule naming one,
// then the scene's, then the node's own `extras`, then the default —, whichever names which.
#[test]
fn the_hlod_settings_read_alone_are_the_full_settings_ones() {
    let (include, instance) = (HLOD_INCLUDE_MARK, HLOD_INSTANCE_MARK);
    let g = json!({"nodes": [
        {"name": "A"}, {"name": "B", "extras": { include: false }},
        {"name": "C", "extras": { instance: true, include: true }},
        {"name": "D", "extras": { instance: false }}, {"name": "E", "mesh": 0},
    ]});
    for settings in [
        json!({}),
        json!({ include: false }),
        json!({ instance: true, "objects": [{"match": {"index": 2}, include: false}] }),
        json!({ include: false, "objects": [{"match": "A", include: true},
                                            {"match": {"index": 0}, include: false}] }),
        json!({"objects": [{"match": "A", instance: true}, {"match": {"index": 0}, include: false},
                           {"match": {"node": {"regex": "^[A-D]$"}}, instance: false}]}),
    ] {
        let objects = ObjectSettings::read(Some(&settings)).expect("reads");
        for node in 0..5 {
            let full = objects.node(&g, node).expect("reads");
            let names = LazyCell::new(|| NodeNames::of(&g, node));
            let alone = objects.hlod(&g, node, &names).expect("reads");
            assert_eq!(
                alone,
                (full.hlod_include, full.hlod_instance),
                "{settings} {node}"
            );
        }
    }
    let refused = json!({"nodes": [{"extras": { include: "no" }}]});
    let names = LazyCell::new(|| NodeNames::of(&refused, 0));
    let objects = ObjectSettings::default();
    assert!(objects.hlod(&refused, 0, &names).is_err());
}
