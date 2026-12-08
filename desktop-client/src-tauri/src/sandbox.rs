//! Where other people's tools run: interpreters inside the shell that have no way to the
//! network, the disk or the screen. A tool is a function from its input to text, with a
//! limit on time, memory and the size of its answer.

use std::time::{Duration, Instant};

pub const TIME_LIMIT: Duration = Duration::from_secs(2);
const MEMORY_LIMIT: usize = 32 * 1024 * 1024;
const STACK_LIMIT: usize = 256 * 1024;
const MAX_OUTPUT: usize = 200_000;
/// WebAssembly runs in slices of this many instructions, with a look at the clock between.
const FUEL_SLICE: u64 = 2_000_000;

#[derive(Debug, PartialEq, Eq)]
pub enum Failure {
    Timeout,
    Memory,
    TooMuchOutput,
    /// What the tool (or its engine) said.
    Error(String),
}

fn limited(output: String) -> Result<String, Failure> {
    if output.len() > MAX_OUTPUT {
        return Err(Failure::TooMuchOutput);
    }
    Ok(output)
}

/// `code` defines `run(input)`; `input` is JSON. A string answer is returned as it is,
/// anything else as indented JSON.
pub fn run_js(code: &str, input: &str) -> Result<String, Failure> {
    use rquickjs::{CatchResultExt, Context, Runtime};

    let engine = |e: rquickjs::Error| Failure::Error(e.to_string());
    let runtime = Runtime::new().map_err(engine)?;
    runtime.set_memory_limit(MEMORY_LIMIT);
    runtime.set_max_stack_size(STACK_LIMIT);
    let deadline = Instant::now() + TIME_LIMIT;
    runtime.set_interrupt_handler(Some(Box::new(move || Instant::now() > deadline)));
    let context = Context::full(&runtime).map_err(engine)?;
    context.with(|ctx| {
        let attempt = || {
            ctx.eval::<(), _>(code).catch(&ctx)?;
            ctx.globals().set("__input", input).catch(&ctx)?;
            ctx.eval::<String, _>(
                "(() => {\
                   const out = run(JSON.parse(__input));\
                   if (out && typeof out.then === 'function') throw new Error('run must not be async');\
                   return typeof out === 'string' ? out : JSON.stringify(out, null, 2) ?? '';\
                 })()",
            )
            .catch(&ctx)
        };
        attempt().map_err(|caught| {
            if Instant::now() > deadline {
                return Failure::Timeout;
            }
            let words = match &caught {
                rquickjs::CaughtError::Exception(e) => e.message().unwrap_or_default(),
                other => other.to_string(),
            };
            if words.contains("out of memory") {
                Failure::Memory
            } else {
                Failure::Error(words)
            }
        })
    })
    .and_then(limited)
}

/// A module without imports that exports `memory`, `alloc(len) -> address` and
/// `run(address, len) -> (address << 32 | len)` of a UTF-8 answer.
pub fn run_wasm(module: &[u8], input: &str) -> Result<String, Failure> {
    use wasmi::{Config, Engine, Linker, Module, Store, StoreLimits, StoreLimitsBuilder, TrapCode, TypedResumableCall};

    let failed = |e: wasmi::Error| match e.as_trap_code() {
        Some(TrapCode::OutOfFuel) => Failure::Timeout,
        _ => Failure::Error(e.to_string()),
    };
    let mut config = Config::default();
    config.consume_fuel(true);
    let engine = Engine::new(&config);
    let module = Module::new(&engine, module).map_err(failed)?;
    let limits: StoreLimits = StoreLimitsBuilder::new().memory_size(MEMORY_LIMIT).table_elements(10_000).instances(1).memories(1).build();
    let mut store = Store::new(&engine, limits);
    store.limiter(|limits| limits);
    // Starting up and handing out room for the input must be quick.
    store.set_fuel(FUEL_SLICE * 5).map_err(failed)?;
    // An empty linker: a module that asks for anything from outside does not start.
    let instance = Linker::<StoreLimits>::new(&engine).instantiate_and_start(&mut store, &module).map_err(failed)?;
    let memory = instance.get_memory(&store, "memory").ok_or_else(|| Failure::Error("no memory is exported".into()))?;
    let alloc = instance.get_typed_func::<i32, i32>(&store, "alloc").map_err(failed)?;
    let run = instance.get_typed_func::<(i32, i32), i64>(&store, "run").map_err(failed)?;

    let outside = || Failure::Error("the tool pointed outside its memory".into());
    let len = i32::try_from(input.len()).map_err(|_| outside())?;
    let at = alloc.call(&mut store, len).map_err(failed)?;
    memory.write(&mut store, at as u32 as usize, input.as_bytes()).map_err(|_| outside())?;
    let deadline = Instant::now() + TIME_LIMIT;
    store.set_fuel(FUEL_SLICE).map_err(failed)?;
    let mut call = run.call_resumable(&mut store, (at, len)).map_err(failed)?;
    let answer = loop {
        match call {
            TypedResumableCall::Finished(answer) => break answer as u64,
            TypedResumableCall::OutOfFuel(paused) => {
                if Instant::now() > deadline {
                    return Err(Failure::Timeout);
                }
                store.set_fuel(FUEL_SLICE.max(paused.required_fuel())).map_err(failed)?;
                call = paused.resume(&mut store).map_err(failed)?;
            }
            TypedResumableCall::HostTrap(_) => return Err(Failure::Error("there is nothing outside to call".into())),
        }
    };
    let (start, size) = ((answer >> 32) as usize, (answer & 0xffff_ffff) as usize);
    if size > MAX_OUTPUT {
        return Err(Failure::TooMuchOutput);
    }
    let end = start.checked_add(size).ok_or_else(outside)?;
    let bytes = memory.data(&store).get(start..end).ok_or_else(outside)?;
    Ok(String::from_utf8_lossy(bytes).into_owned())
}

#[cfg(test)]
mod tests;
