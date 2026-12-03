//! Command line front of the compiler. Hosts talk to it with three streams only:
//! - arguments (one job), `--args FILE` (one job's arguments, a JSON array, which a host writes
//!   there as a job's options outgrow a command line) or `--jobs FILE|-` (a JSON batch) tell it
//!   what to prepare;
//! - stderr carries one JSON event per line: queued, accepted, progress, stall, complete, error, done;
//! - stdout carries the final pointer(s), about a kilobyte each, never the compiled manifest.
//!
//! A JSON line `{"cancel":"*"}` or `{"cancel":"<job>"}` on stdin cancels; killing the process is also safe
//! because every output file is written atomically.
pub(crate) mod cli;
use cli::batch::run_batch;
use cli::cancel::{listen_stdin, Cancellation};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::Write,
    sync::{atomic::AtomicBool, Arc, Mutex},
    time::Instant,
};
use trillion3d_compiler::{
    command_line, compile, fit_ragdoll, implementation_hash, list_nodes, parse_compiler_args,
    plugins, scope_pointer, shared_math::elapsed_ms, CompilerError, Options, COMPILER_VERSION,
    FIT_RAGDOLL_OPTION, FORMAT_VERSION, LIST_NODES_OPTION,
};
/// Per-thread heaps for the Rayon workers (`Cargo.toml`, `mimalloc`).
#[cfg(not(target_family = "wasm"))]
#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;
/// In the page, the system's, a refusal told in the compiler's own line (`cli/refusal.rs`).
#[cfg(target_arch = "wasm32")]
#[global_allocator]
static ALLOCATOR: cli::refusal::Reporting = cli::refusal::Reporting;

fn emit(mut event: Value, job: &str) {
    cli::messages::decorate(&mut event);
    if let Some(object) = event.as_object_mut() {
        object.insert("job".into(), json!(job));
    }
    // One write for the whole line: the error stream is unbuffered, the event's text written piece
    // by piece would be as many writes.
    let line = format!("{event}\n");
    let _ = std::io::stderr().lock().write_all(line.as_bytes());
}
/// A failure as hosts read it: its code, message and, from the catalogue, its public id.
fn error_value(error: &CompilerError) -> Value {
    let mut value = json!({"status":"error","code":error.code,"message":error.message});
    cli::messages::decorate(&mut value);
    value
}

/// What a host needs after a job: where the pointer lives and the run's own report — its metrics,
/// times and memory peak, which the manifest on disk never carries, and `reusedPages`, the
/// pages it found already built (`null` on a kept folder). `reused` says the folder was proven and
/// kept rather than written (`null` otherwise): the manifest on disk describes the product, not
/// this run. `textureSkipped` and `textureNotes` count the texture stage's reasons by catalogue
/// code, so a host summarises them without reading the manifest.
fn pointer(result: &Value, options: &Options) -> Value {
    let key = result["key"].as_str().unwrap_or("");
    let format = result["formatVersion"].as_u64().unwrap_or(0) as u32;
    let mut pointer = scope_pointer(key, &options.scope, format);
    let report = json!({"pointer":options.pointer_path().to_string_lossy(),"cache":options.cache.to_string_lossy(),
  "compilerVersion":result["compilerVersion"],"selectedTriangles":result["selectedTriangles"],"sourceTriangles":result["sourceTriangles"],"selectedNodes":result["selectedNodes"],"totalNodes":result["totalNodes"],"primitives":result["primitives"].as_array().map(|a|a.len()).unwrap_or(0),"simplification":result["simplification"],
  "metrics":result["metrics"],"reusedPages":result["reused"].is_null().then(||result["primitives"].as_array().map(|a|a.iter().filter_map(|p|p["reusedPages"].as_u64()).sum::<u64>())),
  "unsupported":result["unsupported"],"textureSkipped":result["texturePreviews"]["skipped"],"textureNotes":result["texturePreviews"]["notes"],"reused":result["reused"]});
    trillion3d_compiler::support::json::merge(&mut pointer, report);
    pointer
}

/// The events a job tells as it runs, as `job`'s progress events.
fn progress_of(job: &str) -> impl Fn(Value) + Sync + '_ {
    move |mut event| {
        if let Some(object) = event.as_object_mut() {
            object.insert("event".into(), json!("progress"));
        }
        emit(event, job)
    }
}

/// The event of job `id`'s failure `error`, `started` when it began: cancelled or an error.
fn failed(error: &CompilerError, id: &str, started: Instant) {
    let mut event = error_value(error);
    event["event"] = json!(if error.scope() == trillion3d_compiler::Scope::Cancelled {
        "cancelled"
    } else {
        "error"
    });
    event["ms"] = json!(elapsed_ms(started));
    emit(event, id);
}

fn run_job(id: &str, options: &Options) -> Result<Value, CompilerError> {
    let started = Instant::now();
    emit(
        json!({"event":"accepted","ratio":0.0,"source":options.source.to_string_lossy(),"cache":options.cache.to_string_lossy(),"scope":options.scope,"triangleBudget":options.triangle_budget,"threads":options.threads,"ramBudgetMb":options.ram_budget_mb,"simplification":options.simplification}),
        id,
    );
    match compile(options, progress_of(id)) {
        Ok(result) => {
            cli::stalls::emit_worst(&result, id);
            let pointer = pointer(&result, options);
            emit(
                json!({"event":"complete","ratio":1.0,"pointer":pointer,"ms":elapsed_ms(started)}),
                id,
            );
            Ok(pointer)
        }
        Err(error) => {
            failed(&error, id, started);
            Err(error)
        }
    }
}

/// The node list of the job `options` names (`list_nodes`), its conversion's events and its
/// failure told as a compile's.
fn list_job(id: &str, options: &Options) -> Result<Value, CompilerError> {
    let started = Instant::now();
    list_nodes(options, progress_of(id)).inspect_err(|error| failed(error, id, started))
}

/// The ragdoll the job `options` names is fitted with (`fit_ragdoll`), the bones of the nodes
/// `forced` made parts too, its conversion's events and its failure told as a compile's.
fn fit_job(id: &str, options: &Options, forced: &[usize]) -> Result<Value, CompilerError> {
    let started = Instant::now();
    fit_ragdoll(options, forced, progress_of(id)).inspect_err(|error| failed(error, id, started))
}

/// The nodes a fit's flag `flag` asks made parts: none for `FIT_RAGDOLL_OPTION` alone, the JSON
/// list of node ranks after its `=`; `None` for another flag, `Err` for a list that does not read.
fn fit_flag(flag: &str) -> Option<Result<Vec<usize>, String>> {
    if flag == FIT_RAGDOLL_OPTION {
        return Some(Ok(Vec::new()));
    }
    let listed = flag.strip_prefix(FIT_RAGDOLL_OPTION)?.strip_prefix('=')?;
    Some(serde_json::from_str::<Vec<usize>>(listed).map_err(|error| {
        format!("{FIT_RAGDOLL_OPTION}= takes a JSON list of node ranks, not {listed}: {error}")
    }))
}

/// The command line refused, `usage` saying why: told as an `INVALID_ARGS` event; 2.
fn refused_args(usage: String) -> i32 {
    emit(
        json!({"event":"error","status":"error","code":"INVALID_ARGS","message":usage}),
        "job",
    );
    eprintln!("{usage}");
    2
}

/// The one job of the command line `args`, run by `run` (`run_job`, `list_job` for
/// `LIST_NODES_OPTION`, `fit_job` for `FIT_RAGDOLL_OPTION`), its answer printed; 0 once answered,
/// 2 when refused.
fn single(
    args: &[String],
    cancellation: &Arc<Cancellation>,
    run: &dyn Fn(&str, &Options) -> Result<Value, CompilerError>,
) -> i32 {
    match parse_compiler_args(args, cancellation.flag("job")) {
        Ok(options) => {
            listen_stdin(cancellation.clone());
            match run("job", &options) {
                Ok(answer) => {
                    println!("{answer}");
                    0
                }
                Err(error) => {
                    println!("{}", error_value(&error));
                    2
                }
            }
        }
        Err(usage) => refused_args(usage),
    }
}

/// Returns its code rather than calling `process::exit`, which on Windows skips the exit handlers
/// that write the profile of a build trained for profile guidance.
fn main() -> std::process::ExitCode {
    let args = match command_line(std::env::args().skip(1).collect()) {
        Ok(args) => args,
        Err(usage) => return std::process::ExitCode::from(refused_args(usage) as u8),
    };
    let cancellation = Arc::new(Cancellation {
        all: AtomicBool::new(false),
        jobs: Mutex::new(HashMap::new()),
    });
    let code = match args.first().map(String::as_str) {
        Some("--version") => {
            println!(
                "{}",
                json!({"compilerVersion":COMPILER_VERSION,"formatVersion":FORMAT_VERSION,"implementationHash":implementation_hash(),"plugins":plugins::descriptor(),"platform":std::env::consts::OS,"arch":std::env::consts::ARCH})
            );
            0
        }
        // The crate folders the build read, each ending in `/`, then the files it hashed into the
        // implementation hash, one per line (`build_inputs.rs`): what a host compares with the
        // sources to call this binary stale.
        Some("--build-inputs") => {
            print!(
                "{}",
                include_str!(concat!(env!("OUT_DIR"), "/implementation_crates.txt"))
            );
            println!(
                "{}",
                include_str!(concat!(env!("OUT_DIR"), "/implementation_inputs.txt"))
            );
            0
        }
        Some("--jobs") => match args.get(1) {
            Some(path) => match run_batch(path, cancellation) {
                Ok(code) => code,
                Err(message) => {
                    let code = "INVALID_BATCH";
                    let refusal = error_value(&CompilerError::new(code, message));
                    let mut event = refusal.clone();
                    event["event"] = json!("error");
                    emit(event, "*");
                    println!("{refusal}");
                    2
                }
            },
            None => {
                eprintln!("Usage: trillion3d-compiler --jobs FILE|-");
                2
            }
        },
        Some(flag) if flag == LIST_NODES_OPTION => single(&args[1..], &cancellation, &list_job),
        _ => match args.first().map(String::as_str).and_then(fit_flag) {
            Some(Ok(forced)) => {
                let fit = |id: &str, options: &Options| fit_job(id, options, &forced);
                single(&args[1..], &cancellation, &fit)
            }
            Some(Err(usage)) => refused_args(usage),
            None => single(&args, &cancellation, &run_job),
        },
    };
    std::process::ExitCode::from(code as u8)
}
