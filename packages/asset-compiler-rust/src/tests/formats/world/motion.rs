//! What a world places of a model that moves or repeats: its skins and clips per actor, naming the
//! actor's own nodes and the model's own accessors, its instances and its strands.
use super::*;

/// A model placed after a first one, so every rank it names shifts: a joint `Hip` over a skinned
/// `Body`, a clip moving the hip, a node of instances and a node carrying strands.
fn moving(dir: &Path) {
    model(dir, "Models/A/a.gltf", json!([{"mesh":0}]), json!({}));
    let nodes = json!([
        {"name":"Hip","children":[1]},
        {"name":"Body","mesh":0,"skin":0},
        {"name":"Grass","mesh":0,"extensions":{"EXT_mesh_gpu_instancing":{"attributes":{"TRANSLATION":0}}}},
        {"name":"Fur","extensions":{"TRILLION3D_hair_strands":{"counts":1,"positions":0,"groomWidth":0.01}}},
    ]);
    let motion = json!({
        "scenes":[{"nodes":[0,2,3]}],
        "skins":[{"joints":[0],"skeleton":0,"inverseBindMatrices":1}],
        "animations":[{"channels":[{"sampler":0,"target":{"node":0,"path":"rotation"}}],
                       "samplers":[{"input":0,"output":1}]}],
    });
    model(dir, "Models/Robot/robot.gltf", nodes, motion);
}

// Behaviour: a skinned, animated, instanced model with strands enters the world, once per actor:
// each actor's skin and clip name its own nodes, every accessor the model's own, each node the
// actor's layer (the partition takes it where an object can stand).
#[test]
fn a_moving_model_enters_the_world_once_per_actor() {
    let dir = scratch("world", "motion");
    moving(&dir);
    let actors = json!([{"id":"a","source":"Models/A/a.gltf"},
        {"id":"r1","source":"Models/Robot/robot.gltf","settings":{"hlod":"Far"}},
        {"id":"r2","source":"Models/Robot/robot.gltf","translation":[4,0,0]}]);
    let cache = scratch("world", "motion-cache");
    let gltf = prepare(&world(&dir, actors), &cache).expect("the world converts");
    let nodes = gltf["nodes"].as_array().expect("nodes");
    let hips: Vec<usize> = (0..nodes.len())
        .filter(|n| nodes[*n]["name"] == "Hip")
        .collect();
    assert_eq!(hips.len(), 2);
    let skins = gltf["skins"].as_array().expect("skins");
    let clips = gltf["animations"].as_array().expect("animations");
    assert_eq!((skins.len(), clips.len()), (2, 2));
    // The first model poured two accessors: the robot's start at 2.
    for (at, hip) in hips.iter().enumerate() {
        assert_eq!(skins[at]["joints"], json!([hip]));
        assert_eq!(skins[at]["skeleton"], json!(hip));
        assert_eq!(skins[at]["inverseBindMatrices"], json!(3));
        assert_eq!(clips[at]["channels"][0]["target"]["node"], json!(hip));
        assert_eq!(clips[at]["samplers"][0], json!({"input":2,"output":3}));
        let body = &nodes[nodes[*hip]["children"][0].as_u64().expect("body") as usize];
        assert_eq!(body["skin"], json!(at));
    }
    let r1 = of_actor(&gltf, "r1");
    let grass = r1.iter().find(|n| n["name"] == "Grass").expect("grass");
    assert_eq!(
        grass["extensions"]["EXT_mesh_gpu_instancing"]["attributes"]["TRANSLATION"],
        json!(2)
    );
    for node in &r1 {
        assert_eq!(node["extras"]["actorLayer"], "Far", "{}", node["name"]);
        assert!(
            node["extras"].get("hlod").is_none(),
            "no mark: never told unplaced"
        );
    }
    let r2 = of_actor(&gltf, "r2");
    assert!(r2
        .iter()
        .all(|node| node["extras"].get("actorLayer").is_none()));
    let fur = r1.iter().find(|n| n["name"] == "Fur").expect("fur");
    let strands = &fur["extensions"]["TRILLION3D_hair_strands"];
    assert_eq!(
        (&strands["counts"], &strands["positions"]),
        (&json!(3), &json!(2))
    );
    assert_eq!(strands["groomWidth"], json!(0.01), "a number, not a rank");
    clean([dir, cache]);
}

/// A skinned walker whose joint `Hip` heads it, its clips `Idle` and `Walk` moving the hip.
fn walker(dir: &Path) {
    let clip = |name: &str, node: usize| {
        json!({"name":name,"channels":[{"sampler":0,"target":{"node":node,"path":"rotation"}}],
               "samplers":[{"input":0,"output":1}]})
    };
    let nodes = json!([{"name":"Hip","children":[1]},{"name":"Body","mesh":0,"skin":0}]);
    let more = json!({"skins":[{"joints":[0]}],"animations":[clip("Idle",0),clip("Walk",0)]});
    model(dir, "Models/Walker/walker.gltf", nodes, more);
}

// Behaviour: the clip an actor's instanced skinned object chooses by rank among its model's is its
// own copy's rank, where the rank named the model's; a name stays, the bank playing the first of
// that name that moves the skin (`chosen`), the actor's own copy; a rank or a name no animation of
// the model has is not followed, told.
#[test]
fn an_actors_chosen_clip_is_its_own() {
    let dir = scratch("world", "clips");
    walker(&dir);
    let actors = json!([
        {"id":"w1","source":"Models/Walker/walker.gltf",
         "settings":{"hlod":"Far","skinnedInstance":{"clip":"Walk","mobility":"static"}}},
        {"id":"w2","source":"Models/Walker/walker.gltf",
         "settings":{"hlod":"Far","skinnedInstance":{"clip":1,"mobility":"movable"}}}]);
    let cache = scratch("world", "clips-cache");
    let gltf = prepare(&world(&dir, actors), &cache).expect("the world converts");
    let clips = gltf["animations"].as_array().expect("animations");
    let body = |actor: &str| {
        let nodes = of_actor(&gltf, actor);
        let body = nodes.iter().find(|n| n["name"] == "Body").expect("body");
        body["extras"]["skinnedInstance"]["clip"].clone()
    };
    assert_eq!(body("w1"), json!("Walk"), "a name stays");
    assert_eq!(body("w2"), json!(3), "w2's clips start at 2");
    let head = &named(&gltf, "w2")["extras"]["skinnedInstance"]["clip"];
    assert_eq!(head, &json!(3), "its head names its own copy too");
    let hip = &clips[3]["channels"][0]["target"]["node"];
    let hip = &gltf["nodes"][hip.as_u64().expect("hip") as usize];
    assert_eq!(
        (&hip["name"], &hip["extras"]["actor"]),
        (&json!("Hip"), &json!("w2"))
    );
    // A model drawing nothing through a skin plays no clip: a setting naming one refuses nothing.
    model(
        &dir,
        "Models/Prop/prop.gltf",
        json!([{"mesh":0}]),
        json!({}),
    );
    let prop = json!([{"id":"p","source":"Models/Prop/prop.gltf",
        "settings":{"skinnedInstance":{"clip":"Run"}}}]);
    prepare(&world(&dir, prop), &cache).expect("a prop plays no clip");
    // A rank or a name its model does not hold is not followed, told: another actor's would be
    // taken.
    for clip in [json!(2), json!("Run")] {
        let actors = json!([{"id":"w","source":"Models/Walker/walker.gltf",
            "settings":{"skinnedInstance":{"clip":clip}}}]);
        let (gltf, manifest) = told(&dir, &cache, actors);
        let words = ["\"w\"", "names no animation"];
        assert!(
            tells(&manifest, "world-actor-setting-dropped", &words),
            "{manifest}"
        );
        let instance = &named(&gltf, "Body")["extras"]["skinnedInstance"];
        assert!(instance.get("clip").is_none(), "{instance}");
    }
    clean([dir, cache]);
}

// Behaviour: a skin no node of the model's scene bends by — a second rig's, left in the file — is
// left out of the world, never a refusal; its clip comes, its channel naming no node, which the
// compile skips, an actor choosing it naming its own copy, which moves nothing of its skin, as
// compiling the model alone; a skin a reached node bends by naming an unreached joint is left out,
// told, its nodes drawn unbent.
#[test]
fn a_skin_no_reached_node_bends_by_is_left_out() {
    let dir = scratch("world", "leftover");
    let nodes = json!([{"name":"Hip","children":[1]},{"name":"Body","mesh":0,"skin":1},
        {"name":"Other"},{"name":"Rig","mesh":0,"skin":0}]);
    let other = json!({"channels":[{"sampler":0,"target":{"node":2,"path":"rotation"}}],
        "samplers":[{"input":0,"output":1}]});
    // Its skeleton hint names a node the scene does not reach: nothing reads it, it is dropped.
    let skins = json!({"scenes":[{"nodes":[0]}],"skins":[{"joints":[2]},{"joints":[0],"skeleton":2}],
        "animations":[other]});
    model(&dir, "Models/Rig/rig.gltf", nodes, skins);
    let actors = json!([{"id":"r","source":"Models/Rig/rig.gltf"}]);
    let cache = scratch("world", "leftover-cache");
    let gltf = prepare(&world(&dir, actors.clone()), &cache).expect("the world converts");
    let hip = named(&gltf, "Hip");
    let hip = (gltf["nodes"].as_array().expect("nodes").iter()).position(|n| n == hip);
    assert_eq!(gltf["skins"], json!([{"joints":[hip.expect("hip")]}]));
    assert_eq!(named(&gltf, "Body")["skin"], json!(0));
    let target = &gltf["animations"][0]["channels"][0]["target"];
    assert_eq!(
        target,
        &json!({"path":"rotation"}),
        "the other rig's clip moves no node"
    );
    let choosing = json!([{"id":"r","source":"Models/Rig/rig.gltf",
        "settings":{"skinnedInstance":{"clip":0}}}]);
    let gltf = prepare(&world(&dir, choosing), &cache).expect("the world converts");
    let clip = &named(&gltf, "Body")["extras"]["skinnedInstance"]["clip"];
    assert_eq!(clip, &json!(0), "its own copy");
    let nodes = json!([{"name":"Body","mesh":0,"skin":0},{"name":"Away"}]);
    let away = json!({"scenes":[{"nodes":[0]}],"skins":[{"joints":[1]}]});
    model(&dir, "Models/Rig/rig.gltf", nodes, away);
    let (gltf, manifest) = told(&dir, &cache, actors);
    assert!(
        tells(&manifest, "world-actor-content-dropped", &["node 1"]),
        "{manifest}"
    );
    assert!(named(&gltf, "Body").get("skin").is_none(), "drawn unbent");
    clean([dir, cache]);
}

// Behaviour: a clip moving a node the scene does not reach places its model, the channel naming no
// node, where that node poses nothing drawn; one moving a node above a root the world holds still
// is told, its motion left out.
#[test]
fn a_clip_moving_an_unreached_node_tells_only_what_it_poses() {
    let dir = scratch("world", "helper");
    let turn = |node: usize| json!({"sampler":0,"target":{"node":node,"path":"rotation"}});
    let clip = json!([{"channels":[turn(1), turn(0)],"samplers":[{"input":0,"output":1}]}]);
    let helper = json!([{"name":"Helper"},{"name":"Prop","mesh":0}]);
    let scenes = json!({"scenes":[{"nodes":[1]}],"animations":clip});
    model(&dir, "Models/Helper/helper.gltf", helper, scenes.clone());
    let actors = json!([{"id":"h","source":"Models/Helper/helper.gltf"}]);
    let cache = scratch("world", "helper-cache");
    prepare(&world(&dir, actors.clone()), &cache).expect("a helper poses nothing drawn");
    let above = json!([{"name":"Above","children":[1]},{"name":"Prop","mesh":0}]);
    model(&dir, "Models/Helper/helper.gltf", above, scenes);
    let (_, manifest) = told(&dir, &cache, actors);
    assert!(
        tells(&manifest, "world-actor-content-dropped", &["node 0"]),
        "{manifest}"
    );
    clean([dir, cache]);
}

// Behaviour: a clip of events alone, its channel holding the clip's length on a node above a root
// the world holds still (`extras.clipLength`, what the engine's glTF export writes), moves nothing
// there: no motion is told left out.
#[test]
fn a_clip_of_events_alone_above_a_still_root_tells_nothing() {
    let dir = scratch("world", "beat");
    let held = json!({"node":0,"path":"rotation"});
    let held = json!({"sampler":0,"target":held,"extras":{"clipLength":true}});
    let clip = json!([{"channels":[held],"samplers":[{"input":0,"output":1}],
        "extras":{"events":[{"name":"step","time":0}]}}]);
    let above = json!([{"name":"Above","children":[1]},{"name":"Prop","mesh":0}]);
    let scenes = json!({"scenes":[{"nodes":[1]}],"animations":clip});
    model(&dir, "Models/Beat/beat.gltf", above, scenes);
    let cache = scratch("world", "beat-cache");
    let actors = json!([{"id":"b","source":"Models/Beat/beat.gltf"}]);
    let (_, manifest) = told(&dir, &cache, actors);
    assert!(
        !tells(&manifest, "world-actor-content-dropped", &["node 0"]),
        "{manifest}"
    );
    clean([dir, cache]);
}
