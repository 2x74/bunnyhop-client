//! Measurements, ignored by default: the replay viewer's load, step and seek on a real map and replay, and what an open
//! recording costs in memory. Run them in release with `--ignored --nocapture`:
//!   BH_REPLAY_BENCH=/path/map.bsp:/path/run.bhr cargo test --release -p bunnyhop-native-bridge replay_bench
//!   BH_RECORD_BENCH_TICKS=2880000 cargo test --release -p bunnyhop-native-bridge recording_memory_bench
//! And real replays played to the end, one JSON line each with what the client then shows of the run:
//!   BH_REPLAY_SET="map.bsp:run.bhr;map.bsp:other.bhr" cargo test -p bunnyhop-native-bridge real_replays_play
use super::*;
use std::mem::size_of;
use std::time::Instant;

#[test]
#[ignore]
fn replay_bench() {
    let spec = std::env::var("BH_REPLAY_BENCH").expect("BH_REPLAY_BENCH=map.bsp:replay.bhr");
    let (map, replay) = spec.split_once(':').unwrap();
    let map = CString::new(map).unwrap();
    let replay = CString::new(replay).unwrap();
    let error = |c| unsafe { std::ffi::CStr::from_ptr(bh_last_error(c)).to_string_lossy().into_owned() };
    unsafe {
        let c = bh_create();
        let started = Instant::now();
        assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1, "{}", error(c));
        eprintln!("map load {:?}", started.elapsed());
        let started = Instant::now();
        assert_eq!(bh_replay_load(c, replay.as_ptr()), 1, "{}", error(c));
        assert_eq!(bh_replay_keyframes(c, 1), 1);
        let playback = || (*c).map.as_ref().unwrap().playback.as_ref().unwrap();
        let ticks = playback().data.commands.len() as u32;
        let checkpoints = playback().data.checkpoints.len();
        eprintln!("replay load {:?}: {ticks} ticks, {checkpoints} checkpoints", started.elapsed());
        // Positions from playing the whole replay once, to check every seek against.
        let mut out = BhSnapshot::default();
        assert_eq!(bh_replay_seek(c, 0, &mut out), 1);
        let mut positions = vec![out.player.position];
        let started = Instant::now();
        for _ in 0..ticks {
            assert_eq!(bh_replay_step(c, &mut out), 1, "{}", error(c));
            positions.push(out.player.position);
        }
        let elapsed = started.elapsed();
        eprintln!(
            "played {ticks} ticks in {elapsed:?} ({:.2} us/tick); keyframes {} every {} ticks, {} MiB",
            elapsed.as_secs_f64() * 1e6 / ticks as f64,
            playback().keyframes.len(),
            playback().keyframes.interval(),
            playback().keyframes.bytes() >> 20
        );
        // Again with every keyframe already kept: the simulation alone.
        assert_eq!(bh_replay_seek(c, 0, &mut out), 1);
        let started = Instant::now();
        for _ in 0..ticks {
            assert_eq!(bh_replay_step(c, &mut out), 1);
        }
        eprintln!("replayed in {:?}", started.elapsed());
        let mut slowest = std::time::Duration::ZERO;
        let mut total = std::time::Duration::ZERO;
        let mut seed = 0x2545_f491_u32;
        let seeks = 200;
        for _ in 0..seeks {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            let tick = seed % (ticks + 1);
            let started = Instant::now();
            assert_eq!(bh_replay_seek(c, tick, &mut out), 1, "{}", error(c));
            let elapsed = started.elapsed();
            slowest = slowest.max(elapsed);
            total += elapsed;
            let expected = positions[tick as usize];
            assert!(out.player.position.iter().zip(expected).all(|(a, b)| a.to_bits() == b.to_bits()), "tick {tick}");
        }
        eprintln!("{seeks} random seeks: mean {:?}, slowest {slowest:?}", total / seeks);
        // Seeks onto keyframes: the restore alone.
        let interval = playback().keyframes.interval();
        let started = Instant::now();
        for i in 0..20 {
            assert_eq!(bh_replay_seek(c, interval * (1 + (i * 7) % (ticks / interval - 1)), &mut out), 1);
        }
        eprintln!("restore {:?}", started.elapsed() / 20);
        // A comparison ghost: loaded and read tick by tick as the client did, and streamed.
        let started = Instant::now();
        let handle = bh_ghost_load(c, replay.as_ptr());
        assert_ne!(handle, 0, "{}", error(c));
        let loaded = started.elapsed();
        let started = Instant::now();
        let mut events = BhReplayEvents::default();
        for tick in 0..=ticks {
            assert_eq!(bh_ghost_events(c, handle, tick.max(1) - 1, tick, &mut events), 1);
        }
        eprintln!("ghost load {loaded:?}, then per-tick events {:?}", started.elapsed());
        assert_eq!(bh_ghost_free(c, handle), 1);
        unsafe extern "C" fn count(data: *mut c_void, _: *const BhGhostFrame, e: *const BhReplayEvents) -> c_int {
            let counts = unsafe { &mut *data.cast::<(u64, u64)>() };
            counts.0 += 1;
            counts.1 += u64::from(unsafe { (*e).cosmetic != 0 || (*e).inspect_signal != 0 });
            1
        }
        let mut counts = (0u64, 0u64);
        let started = Instant::now();
        let sink_data = (&raw mut counts).cast();
        let info = bh_ghost_stream(c, replay.as_ptr(), None, ptr::null_mut(), Some(count), sink_data, ptr::null_mut());
        assert!(!info.is_null(), "{}", error(c));
        eprintln!("ghost stream {:?}: {} frames, {} ticks with events", started.elapsed(), counts.0, counts.1);
        bh_destroy(c);
    }
}

#[test]
#[ignore]
fn recording_tick_sizes() {
    eprintln!(
        "BhCmd {} Option<Look> {} Checkpoint {} segments Tick {}",
        size_of::<BhCmd>(),
        size_of::<Option<crate::BhLookSampleV2>>(),
        size_of::<crate::recording::Checkpoint>(),
        size_of::<(BhCmd, Option<crate::BhLookSampleV2>, Option<crate::recording::Checkpoint>)>()
    );
}

fn resident_kib() -> u64 {
    let pid = std::process::id().to_string();
    let out = std::process::Command::new("ps").args(["-o", "rss=", "-p", &pid]).output().unwrap();
    String::from_utf8_lossy(&out.stdout).trim().parse().unwrap()
}

/// `BH_RECORD_BENCH_TICKS` ticks of an open recording, and the process growth they cost.
#[test]
#[ignore]
fn recording_memory_bench() {
    let ticks: u64 = std::env::var("BH_RECORD_BENCH_TICKS").map_or(2_880_000, |v| v.parse().unwrap());
    let fixture = Fixture::new();
    let path = fixture.file("map.bsp", &bsp(&[]));
    let zones = timer_zones();
    unsafe {
        let c = bh_create();
        assert_eq!(bh_load_map(c, path.as_ptr(), ptr::null()), 1);
        let options = BhRunOptions { rules: 1, ..BhRunOptions::default() };
        assert_eq!(bh_run_configure(c, &options, zones.as_ptr(), 2), 1);
        assert_eq!(bh_record_begin(c, ptr::null(), c"autohop".as_ptr(), c"test".as_ptr(), 100), 1);
        let before = resident_kib();
        let started = Instant::now();
        let mut s = BhState::default();
        let mut slowest = std::time::Duration::ZERO;
        for tick in 0..ticks {
            // Changing values, so the memory compressor can't fold the history into zero pages.
            let cmd = BhCmd { yaw: (tick % 36_000) as f32 * 0.01, buttons: (tick % 7) as u32, ..BhCmd::default() };
            let look = crate::BhLookSampleV2 {
                base: tick as f64 * 0.5,
                k: 0.022,
                count: (tick % 9_999) as f64,
                epoch: tick as u32,
                kind: 1,
                frames: (tick % 3) as u32,
                events: (tick % 5) as u32,
                reports: 1,
            };
            let tick_started = Instant::now();
            assert_eq!(bh_step_look_v2(c, &cmd, &look, &mut s), 1);
            slowest = slowest.max(tick_started.elapsed());
        }
        let after = resident_kib();
        let mut run = BhRunState::default();
        assert_eq!(bh_run_state(c, &mut run), 1);
        assert_eq!((run.recording, run.recording_valid, run.total_commands), (1, 1, ticks));
        let data = &(*c).map.as_ref().unwrap().recorder.as_ref().unwrap().data;
        let held = data.commands.len() * size_of::<BhCmd>()
            + data.looks.len() * size_of::<Option<crate::BhLookSampleV2>>()
            + data.checkpoints.len() * size_of::<crate::recording::Checkpoint>();
        let reserved = data.commands.capacity() * size_of::<BhCmd>()
            + data.looks.capacity() * size_of::<Option<crate::BhLookSampleV2>>()
            + data.checkpoints.capacity() * size_of::<crate::recording::Checkpoint>();
        eprintln!(
            "held {} MiB ({:.1} B/tick), reserved {} MiB, looks stored {}",
            held >> 20,
            held as f64 / ticks as f64,
            reserved >> 20,
            data.looks.iter().filter(|l| l.is_some()).count()
        );
        // macOS compresses idle pages, so its resident size undercounts; `footprint` includes them.
        let pid = std::process::id().to_string();
        if let Ok(out) = std::process::Command::new("footprint").args(["-p", &pid]).output() {
            let text = String::from_utf8_lossy(&out.stdout);
            text.lines().filter(|l| l.contains("phys_footprint")).for_each(|l| eprintln!("{}", l.trim()));
        }
        eprintln!(
            "{ticks} ticks in {:?}: resident +{} MiB ({:.1} B/tick), slowest tick {slowest:?}",
            started.elapsed(),
            (after - before) / 1024,
            (after - before) as f64 * 1024.0 / ticks as f64
        );
        // The same recording stopped at a cap of that length, then written.
        (*c).map.as_mut().unwrap().record_command_limit = ticks + 1;
        assert_eq!(bh_step(c, &BhCmd::default(), &mut s), 1);
        let output = fixture.0.join("capped.bhr");
        let output_c = CString::new(output.to_str().unwrap()).unwrap();
        let started = Instant::now();
        assert_eq!(bh_record_write_capped_bhr(c, output_c.as_ptr()), 1);
        eprintln!(
            "capped BHR written in {:?}: {} KiB",
            started.elapsed(),
            std::fs::metadata(&output).unwrap().len() >> 10
        );
        let started = Instant::now();
        let decoded = replay::Decoded::load(&output).unwrap();
        eprintln!("decoded {} commands in {:?}", decoded.commands.len(), started.elapsed());
        bh_destroy(c);
    }
}

/// Every replay of the set plays to its end: a tick that differs from the recording's checkpoints fails the step.
#[test]
#[ignore]
fn real_replays_play() {
    let set = std::env::var("BH_REPLAY_SET").expect("BH_REPLAY_SET=map.bsp:run.bhr;...");
    let mut failed = 0;
    for spec in set.split(';').filter(|spec| !spec.is_empty()) {
        let (map, replay) = spec.split_once(':').unwrap();
        let (map, path) = (CString::new(map).unwrap(), CString::new(replay).unwrap());
        unsafe {
            let c = bh_create();
            let error = || std::ffi::CStr::from_ptr(bh_last_error(c)).to_string_lossy().into_owned();
            assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1, "{}", error());
            let mut problem = String::new();
            let mut run = BhRunState::default();
            let mut played = 0;
            let mut total = 0;
            let mut style = String::new();
            if bh_replay_load(c, path.as_ptr()) == 1 {
                let playback = (*c).map.as_ref().unwrap().playback.as_ref().unwrap();
                total = playback.data.commands.len();
                style = playback.data.style.clone();
                let mut out = BhSnapshot::default();
                while played < total {
                    if bh_replay_step(c, &mut out) != 1 {
                        problem = error();
                        break;
                    }
                    played += 1;
                }
                assert_eq!(bh_run_state(c, &mut run), 1, "{}", error());
            } else {
                problem = error();
            }
            failed += u32::from(!problem.is_empty());
            println!(
                "{}",
                serde_json::json!({"replay": replay, "style": style, "played": played, "total": total, "status": run.status,
                    "ticks": run.end_tick - run.start_tick, "jumps": run.jumps, "strafes": run.strafes,
                    "sync": run.sync_percent, "problem": problem})
            );
            bh_destroy(c);
        }
    }
    assert_eq!(failed, 0);
}
