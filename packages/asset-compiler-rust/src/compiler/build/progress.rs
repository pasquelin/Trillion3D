//! Whole-job progress estimate: the fraction each progress event carries.
use serde_json::{json, Value};

/// Where the HLOD actors' band starts in a job that builds none, and where it ends in any job.
const HLOD_BAND: (f64, f64) = (0.98, 0.989);

/// Where the HLOD actors' band starts in a job that builds them: every stage before it is drawn
/// within the bar's first 0.3, the share of its time the editor's district world of 722 actors
/// spends before them in the browser — 73 to 102 s, then 180 to 205 s on its 67 cells' actors.
const HLOD_FIRST: f64 = 0.3;

/// `completed` over `total` of `event`, from 0 to 1; 0 when it names no total.
fn fraction(event: &Value, (completed, total): (&str, &str)) -> f64 {
    let total = event[total].as_f64().unwrap_or(0.0);
    if total > 0.0 {
        (event[completed].as_f64().unwrap_or(0.0) / total).clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Whole-job completion estimate attached to every progress event, so a host draws one bar without
/// knowing the phases: source import (FBX/OBJ) up to 0.30, glTF import 0.35, clustering 0.35–0.95
/// spread over the primitives announced by the `import` event, root bundles 0.95–0.96, coplanar cuts
/// 0.96–0.97, voxels 0.977, lights 0.98, HLOD actors 0.98–0.989, the distance fields' and the mesh
/// imprints' files, written once the world's cells joined them, 0.9895 and 0.9898, reused folder 0.98,
/// prune 0.99, pointer 1. A job that `builds_hlod` draws every stage before its actors within
/// `HLOD_FIRST` instead, its actors from there to 0.989, each cell's job advancing them by its
/// share of their work (`workCompleted` over `workTotal`, `hlod/chain/builds/schedule.rs`).
///
/// This estimate never goes backwards: a phase the table does not know keeps the
/// last progress reached, and a job that imports several files does not restart
/// its bar.
pub(crate) fn with_ratio(
    progress: impl Fn(Value) + Sync,
    builds_hlod: bool,
) -> impl Fn(Value) + Sync {
    let state = std::sync::Mutex::new((0usize, 0usize, 0.0f64));
    let first = if builds_hlod { HLOD_FIRST } else { HLOD_BAND.0 };
    move |mut event: Value| {
        let frac = |e: &Value| fraction(e, ("completed", "total"));
        // Events come from several threads: counting and forwarding under one lock keeps ratios monotone.
        let mut guard = state.lock().unwrap();
        // A stage before the actors, drawn within their band's start.
        let before = |ratio: f64| ratio * first / HLOD_BAND.0;
        let ratio = match event["phase"].as_str() {
            Some("import-source") => before(match event["step"].as_str() {
                Some("parse") => {
                    let files = event["files"].as_f64().unwrap_or(1.0).max(1.0);
                    0.20 * ((event["index"].as_f64().unwrap_or(0.0) + frac(&event)) / files)
                }
                Some("meshes") => 0.20 + 0.08 * frac(&event),
                Some("write") => 0.29,
                _ => 0.30,
            }),
            Some("import") => {
                guard.0 = event["primitives"].as_u64().unwrap_or(0) as usize;
                before(0.35)
            }
            Some("primitive") => {
                guard.1 += 1;
                before(if guard.0 > 0 {
                    0.35 + 0.60 * (guard.1 as f64 / guard.0 as f64).min(1.0)
                } else {
                    0.35
                })
            }
            Some("geometry") => before(0.95 + 0.01 * frac(&event)),
            Some("coplanar") => before(0.96 + 0.005 * frac(&event)),
            // Textures bake between coplanar layers and the voxels: one image per step.
            Some("textures") => before(0.965 + 0.005 * frac(&event)),
            Some("voxels") => before(0.977),
            // Written after the tables' stage (`products.rs`): past the HLOD actors' band.
            Some("distanceFields") => 0.9895,
            Some("meshImprints") => 0.9898,
            Some("rayTracing") => 0.9899,
            Some("hairStrands") => 0.9899,
            Some("bakedLightVolume") => before(0.9785 + 0.0015 * frac(&event)),
            Some("lights") => before(0.98),
            // The HLOD actors build inside the tables' stage: each cell's job its share of their
            // work, or one step each where the event names none.
            Some("hlod") => {
                let work = fraction(&event, ("workCompleted", "workTotal"));
                let done = if event["workTotal"].as_f64().unwrap_or(0.0) > 0.0 {
                    work
                } else {
                    frac(&event)
                };
                first + (HLOD_BAND.1 - first) * done
            }
            // A proven folder skips clustering to the pointer: the bar jumps there, and
            // a folder refused (`completed` 0) leaves it where it was.
            Some("reuse") => 0.98 * frac(&event),
            Some("prune") => 0.99,
            Some("complete") => 1.0,
            _ => guard.2,
        };
        // A host bar never goes down: a phase slower than expected, or unknown to
        // this table, keeps the progress already announced rather than restarting
        // from zero.
        let ratio = ratio.max(guard.2);
        guard.2 = ratio;
        if let Some(object) = event.as_object_mut() {
            object.insert("ratio".into(), json!((ratio * 1000.0).round() / 1000.0));
            // The process high-water mark so far: the event where it jumps names the stage.
            object.insert(
                "peakRssBytes".into(),
                json!(crate::support::perf::rss::peak_bytes()),
            );
        }
        progress(event);
    }
}

#[cfg(test)]
mod tests;
