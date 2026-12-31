use super::*;
use sha2::Digest;

fn bytes(value: &serde_json::Value) -> Vec<u8> {
    value
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_u64().unwrap() as u8)
        .collect()
}

#[test]
fn web_v10_oracle_decodes_fractional_turns_and_bounds_malformed_data() {
    let fixture = Fixture::new();
    let map_bytes = bsp(&[]);
    let sha = sha2::Sha256::digest(&map_bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    let output = match std::process::Command::new("bun")
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("tools/replay-v10-vectors.ts"))
        .arg(sha)
        .output()
    {
        Ok(output) => output,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            eprintln!("skipping external v10 encoder/decoder oracle: bun is not installed");
            return;
        }
        Err(e) => panic!("v10 oracle: {e}"),
    };
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let oracle: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    for v in oracle["vectors"].as_array().unwrap() {
        let name = v["name"].as_str().unwrap();
        let raw = bytes(&v["raw"]);
        let decoded = replay::Decoded::parse(&raw).unwrap();
        let expected = v["commands"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| BhCmd {
                forward: row[0].as_i64().unwrap() as f32,
                side: row[1].as_i64().unwrap() as f32,
                buttons: row[2].as_u64().unwrap() as u32,
                yaw: f32::from_bits(row[3].as_u64().unwrap() as u32),
                pitch: f32::from_bits(row[4].as_u64().unwrap() as u32),
            })
            .collect::<Vec<_>>();
        assert_eq!(decoded.commands.len(), expected.len(), "{name}");
        for (i, (actual, expected)) in decoded.commands.iter().zip(&expected).enumerate() {
            assert_eq!(
                (
                    actual.forward.to_bits(),
                    actual.side.to_bits(),
                    actual.buttons,
                    actual.yaw.to_bits(),
                    actual.pitch.to_bits()
                ),
                (
                    expected.forward.to_bits(),
                    expected.side.to_bits(),
                    expected.buttons,
                    expected.yaw.to_bits(),
                    expected.pitch.to_bits()
                ),
                "{name} tick {i}"
            );
        }
        let info: serde_json::Value = serde_json::from_slice(decoded.info.as_bytes()).unwrap();
        assert_eq!(info["version"], 10);
        assert_eq!(info["counted"], true);
        assert_eq!(
            decoded.settings.stamina != 0,
            v["stamina"].as_bool().unwrap()
        );
        let checkpoints = v["checkpoints"].as_array().unwrap();
        assert_eq!(decoded.checkpoints.len(), checkpoints.len());
        for ((tick, position, velocity), expected) in decoded.checkpoints.iter().zip(checkpoints) {
            assert_eq!(u64::from(*tick), expected["tick"].as_u64().unwrap());
            for (actual, key) in [(position, "position"), (velocity, "velocity")] {
                let expected = expected[key]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|v| (v.as_f64().unwrap() as f32).to_bits())
                    .collect::<Vec<_>>();
                assert_eq!(
                    actual.map(f32::to_bits).as_slice(),
                    expected,
                    "telemetry/checkpoint alignment: {name}"
                );
            }
        }
        if !expected.is_empty() {
            assert_eq!(decoded.cosmetic.len(), 2);
            assert_eq!(decoded.inspect.len(), 3);
        }
        // Every prefix of the mandatory body must fail, including partial f64
        // counts, rebase records, telemetry varints and checkpoints.
        let core = bytes(&v["core"]);
        for len in 0..core.len() {
            assert!(
                replay::Decoded::parse(&core[..len]).is_err(),
                "{name}: accepted truncated prefix {len}"
            );
        }
        let path = fixture.file(&format!("{name}.bhr"), &bytes(&v["gzip"]));
        assert_eq!(
            replay::Decoded::load(Path::new(path.to_str().unwrap()))
                .unwrap()
                .commands
                .len(),
            expected.len()
        );
        // Arbitrary checkpoint coordinates test decoding only; the other fixtures
        // exercise public import, playback, seeking and ghost APIs against Game.
        if name != "checkpoints" {
            unsafe { playback_and_ghost(&fixture, &map_bytes, &path, &expected) };
        }
    }
    for v in oracle["malformed"].as_array().unwrap() {
        let error = replay::Decoded::parse(&bytes(&v["raw"]))
            .err()
            .expect("accepted malformed v10");
        assert!(
            error.contains(v["error"].as_str().unwrap()),
            "{}: {error}",
            v["name"]
        );
    }
}

unsafe fn playback_and_ghost(
    fixture: &Fixture,
    map_bytes: &[u8],
    path: &CString,
    commands: &[BhCmd],
) {
    unsafe {
        let c = bh_create();
        let map = fixture.file("fixture.bsp", map_bytes);
        assert_eq!(bh_load_map(c, map.as_ptr(), fixture.root().as_ptr()), 1);
        let initial = (*c).map.as_ref().unwrap().game.snapshot_bytes();
        // Library import is independent of a loaded map.
        let library = bh_create();
        let mut count = 0;
        assert!(!bh_replay_header(library, path.as_ptr(), &mut count).is_null());
        assert!(count > 0);
        assert!((*library).map.is_none());
        bh_destroy(library);

        let ghost = replay::bh_ghost_load(c, path.as_ptr());
        assert!(
            ghost > 0,
            "{}",
            CStr::from_ptr(bh_last_error(c)).to_string_lossy()
        );
        unsafe extern "C" fn cancel_after(data: *mut c_void) -> c_int {
            let remaining = unsafe { &mut *data.cast::<usize>() };
            *remaining = remaining.saturating_sub(1);
            i32::from(*remaining == 0)
        }
        let mut remaining = 6 + commands.len().min(4);
        assert_eq!(replay::bh_ghost_load_cancellable(c, path.as_ptr(), Some(cancel_after),
            (&mut remaining as *mut usize).cast()), 0);
        assert_eq!(remaining, 0);
        assert_eq!(initial, (*c).map.as_ref().unwrap().game.snapshot_bytes());
        let mut remaining = 3usize;
        let fresh = bh_create();
        assert_eq!(bh_load_map_cancellable(fresh, map.as_ptr(), ptr::null(), Some(cancel_after),
            (&mut remaining as *mut usize).cast()), 0);
        assert_eq!(remaining, 0);
        bh_destroy(fresh);
        assert_eq!(initial, (*c).map.as_ref().unwrap().game.snapshot_bytes());
        assert_eq!(replay::bh_replay_load(c, path.as_ptr()), 1);
        let decoded = replay::Decoded::load(Path::new(path.to_str().unwrap())).unwrap();
        let parsed = bunnyhop_core::parse_bsp(map_bytes).unwrap();
        let mut expected = Game::load(&parsed).unwrap();
        expected.set_settings(decoded.settings.checked().unwrap());
        expected.reset();
        expected.set_position([10.0, 20.0, 100.0], 45.0);
        expected.set_restart_names("runner", "player");
        let mut snapshot = BhSnapshot::default();
        for (i, cmd) in commands.iter().enumerate() {
            expected
                .step(Cmd {
                    forward: cmd.forward,
                    side: cmd.side,
                    yaw: cmd.yaw,
                    pitch: cmd.pitch,
                    buttons: cmd.buttons,
                })
                .unwrap();
            assert_eq!(
                replay::bh_replay_step(c, &mut snapshot),
                1,
                "{}",
                CStr::from_ptr(bh_last_error(c)).to_string_lossy()
            );
            state_equal(snapshot.player, BhState::from(&expected));
            assert_eq!(
                (*c).map.as_ref().unwrap().last_command.yaw.to_bits(),
                cmd.yaw.to_bits()
            );
            let mut frame = BhGhostFrame::default();
            assert_eq!(
                replay::bh_ghost_frame(c, ghost, i as u32 + 1, &mut frame),
                1
            );
            let mut ghost_command = BhCmd::default();
            assert_eq!(replay::bh_ghost_command(c, ghost, i as u32 + 1, &mut ghost_command), 1);
            assert_eq!(ghost_command.buttons, cmd.buttons);
            assert_eq!(ghost_command.forward.to_bits(), cmd.forward.to_bits());
            assert_eq!(ghost_command.side.to_bits(), cmd.side.to_bits());
            assert_eq!(frame.yaw.to_bits(), cmd.yaw.to_bits());
            assert_eq!(frame.pitch.to_bits(), cmd.pitch.to_bits());
            assert_eq!(
                frame.position.map(f32::to_bits),
                snapshot.player.position.map(f32::to_bits)
            );
            assert_eq!(
                frame.velocity.map(f32::to_bits),
                snapshot.player.velocity.map(f32::to_bits)
            );
        }
        assert_eq!(
            replay::bh_replay_seek(c, commands.len() as u32, &mut snapshot),
            1
        );
        state_equal(snapshot.player, BhState::from(&expected));
        assert_eq!(replay::bh_replay_seek(c, 0, &mut snapshot), 1);
        assert_eq!(snapshot.player.tick, 0);
        assert_eq!(replay::bh_ghost_free(c, ghost), 1);
        bh_destroy(c);
    }
}

#[test]
fn replay_varints_reject_overflow_and_unterminated_values() {
    for (bytes, error) in [
        (&[0xff, 0xff, 0xff, 0xff, 0x10][..], "bad replay varint"),
        (&[0x80; 6][..], "bad replay varint"),
        (&[0x80][..], "truncated replay"),
    ] {
        // A legacy header's first command-independent varint is its zone count.
        // Reader itself lives in replay, so test overflow through a minimal v7 body.
        let mut raw = b"BHRP\x07\x00\x01\x00\x00".to_vec();
        raw.extend([0; 32]);
        for f in [1.0 / 128.0f32, 1000.0, 5.0, 4.0, 75.0, 800.0, 260.0, 0.0] {
            raw.extend(f.to_le_bytes());
        }
        raw.extend([0; 12]);
        raw.extend(b"\x00\x00\x07autohop\x0f\x02");
        raw.extend(bytes);
        assert_eq!(replay::Decoded::parse(&raw).err().unwrap(), error);
    }
}

#[test]
fn legacy_and_fractional_look_apis_record_the_filtered_command() {
    let fixture = Fixture::new();
    unsafe {
        let c = bh_create();
        let map = fixture.file("input.bsp", &bsp(&[]));
        assert_eq!(bh_load_map(c, map.as_ptr(), fixture.root().as_ptr()), 1);
        assert_eq!(bh_style_set(c, c"wonly".as_ptr()), 1);
        assert_eq!(bh_set_velocity(c, 300.0, 0.0, 0.0), 1);
        let mut state = BhState::default();
        assert_eq!(bh_state(c, &mut state), 1);
        assert_eq!(state.grounded, 0);
        // Previously live SSJ used this physical D input, whereas replay used
        // the filtered zero movement. The accessor is the sole canonical input.
        let physical = BhCmd {
            side: 450.0,
            yaw: 90.0,
            buttons: 1 << 10,
            ..BhCmd::default()
        };
        let legacy = BhLookSample {
            base: 90.0,
            k: 0.044,
            kind: 1,
            ..BhLookSample::default()
        };
        assert_eq!(bh_step_look(c, &physical, &legacy, &mut state), 1);
        let mut filtered = BhCmd::default();
        assert_eq!(bh_last_command(c, &mut filtered), 1);
        assert_eq!(
            (
                filtered.forward,
                filtered.side,
                filtered.buttons,
                filtered.yaw
            ),
            (0.0, 0.0, 0, 90.0)
        );

        assert_eq!(bh_style_set(c, c"autohop".as_ptr()), 1);
        let zones = timer_zones();
        assert_eq!(
            bh_run_configure(c, &BhRunOptions::default(), zones.as_ptr(), zones.len()),
            1
        );
        assert_eq!(
            bh_record_begin(
                c,
                ptr::null(),
                c"autohop".as_ptr(),
                c"input-test".as_ptr(),
                100
            ),
            1
        );
        let mut commands = Vec::new();
        for i in 0..4 {
            let look = BhLookSampleV2 {
                base: 45.0 + i as f64 * 210.0 * f64::from(BhSettings::default().tick_interval),
                k: 0.044,
                count: if i == 0 { 1.0 } else { i as f64 + 0.5 },
                epoch: i,
                kind: if i == 0 { 1 } else { 6 },
                frames: 1,
                events: 2,
                reports: 2,
            };
            let command = BhCmd {
                yaw: look::yaw(look.base, look.count, look.k),
                buttons: if i == 0 { 0 } else { 1 << 7 },
                ..BhCmd::default()
            };
            if i == 0 {
                // Actual legacy entry point still accepts exactly its original layout.
                let legacy = BhLookSample {
                    base: look.base,
                    k: look.k,
                    count: 1,
                    epoch: 0,
                    kind: 1,
                    frames: 1,
                    events: 2,
                    reports: 2,
                };
                assert_eq!(bh_step_look(c, &command, &legacy, &mut state), 1);
            } else {
                assert_eq!(bh_step_look_v2(c, &command, &look, &mut state), 1);
            }
            commands.push(command);
        }
        let path = CString::new(fixture.0.join("look-v2.bhr").to_str().unwrap()).unwrap();
        // Serialize captured input directly: this four-tick fixture is not a
        // completed timed run and must not pass the public completed-run gate.
        (*c).map
            .as_ref()
            .unwrap()
            .recorder
            .as_ref()
            .unwrap()
            .data
            .write_bhr(Path::new(path.to_str().unwrap()))
            .unwrap();
        assert_eq!(bh_record_end(c), 1);
        let replay = replay::Decoded::load(Path::new(path.to_str().unwrap())).unwrap();
        let info: serde_json::Value = serde_json::from_slice(replay.info.as_bytes()).unwrap();
        assert_eq!(info["version"], 10);
        assert_eq!(replay::bh_replay_load(c, path.as_ptr()), 1);
        let mut snapshot = BhSnapshot::default();
        for expected in commands {
            assert_eq!(replay::bh_replay_step(c, &mut snapshot), 1);
            assert_eq!(bh_last_command(c, &mut filtered), 1);
            assert_eq!(
                (filtered.yaw.to_bits(), filtered.buttons),
                (expected.yaw.to_bits(), expected.buttons)
            );
        }
        bh_destroy(c);
    }
}

/// A replay of `ticks` commands that jump, strafe and turn on a floor, written as a capped recording.
unsafe fn moving_replay(fixture: &Fixture, map: &CString, ticks: u64) -> CString {
    let zones = timer_zones();
    let output = fixture.0.join("moving.bhr");
    let output = CString::new(output.to_str().unwrap()).unwrap();
    unsafe {
        let c = bh_create();
        assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1);
        let options = BhRunOptions { rules: 1, ..BhRunOptions::default() };
        assert_eq!(bh_run_configure(c, &options, zones.as_ptr(), zones.len()), 1);
        assert_eq!(bh_reset(c), 1);
        (*c).map.as_mut().unwrap().record_command_limit = ticks;
        assert_eq!(bh_record_identity(c, c"bunnyhop-native/test".as_ptr()), 1);
        assert_eq!(bh_record_begin(c, ptr::null(), c"autohop".as_ptr(), c"test".as_ptr(), 7), 1);
        let mut state = BhState::default();
        for tick in 0..ticks {
            let side = if (tick / 37) % 2 == 0 { 450.0 } else { -450.0 };
            let cmd = BhCmd {
                forward: if tick % 300 < 200 { 450.0 } else { 0.0 },
                side,
                yaw: (tick as f32 * 0.7) % 360.0,
                pitch: 0.0,
                buttons: if tick % 50 < 25 { 2 } else { 0 },
            };
            assert_eq!(bh_step(c, &cmd, &mut state), 1);
        }
        assert_eq!(bh_record_write_capped_bhr(c, output.as_ptr()), 1);
        bh_destroy(c);
    }
    output
}

unsafe fn snapshot_bytes(c: *mut BhContext) -> Vec<u8> {
    unsafe { (*c).map.as_ref().unwrap().game.snapshot_bytes() }
}

#[test]
fn replay_seeks_through_keyframes_match_playing_from_the_start() {
    const TICKS: u64 = 3_000;
    let fixture = Fixture::new();
    let map = fixture.file("ground.bsp", &ground_bsp(&[]));
    unsafe {
        let replay = moving_replay(&fixture, &map, TICKS);
        let reference = bh_create();
        assert_eq!(bh_load_map(reference, map.as_ptr(), ptr::null()), 1);
        assert_eq!(bh_replay_load(reference, replay.as_ptr()), 1);
        let mut snapshot = BhSnapshot::default();
        assert_eq!(bh_replay_seek(reference, 0, &mut snapshot), 1);
        let mut expected = vec![snapshot_bytes(reference)];
        for _ in 0..TICKS {
            assert_eq!(bh_replay_step(reference, &mut snapshot), 1);
            expected.push(snapshot_bytes(reference));
        }
        assert_ne!(expected[0], expected[TICKS as usize], "the replay moves");
        // A small budget thins the keyframes while seeking; the states must not change.
        for budget in [usize::MAX, 20_000] {
            let c = bh_create();
            assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1);
            assert_eq!(bh_replay_load(c, replay.as_ptr()), 1);
            assert_eq!(bh_replay_keyframes(c, 1), 1);
            (*c).map.as_mut().unwrap().playback.as_mut().unwrap().keyframes.budget_bytes = budget;
            // Forward from the start, back through keyframes, on from where playback is, and the ends.
            for tick in [2_999, 120, 2_400, 2_450, 2_399, 0, 3_000, 1_777, 1_778, 101, 99, 2_000] {
                assert_eq!(bh_replay_seek(c, tick, &mut snapshot), 1);
                assert_eq!(snapshot.player.tick, tick);
                assert!(snapshot_bytes(c) == expected[tick as usize], "seek to {tick}, budget {budget}");
                if tick < TICKS as u32 {
                    assert_eq!(bh_replay_step(c, &mut snapshot), 1);
                    assert!(snapshot_bytes(c) == expected[tick as usize + 1], "step after {tick}");
                }
            }
            let keyframes = &(*c).map.as_ref().unwrap().playback.as_ref().unwrap().keyframes;
            assert!(keyframes.len() > 1);
            assert!(budget == usize::MAX || keyframes.interval() > 100, "{} bytes", keyframes.bytes());
            bh_destroy(c);
        }
        // In slices, as the viewer seeks a fresh replay: each stop is the state playing would have there.
        let c = bh_create();
        assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1);
        assert_eq!(bh_replay_load(c, replay.as_ptr()), 1);
        assert_eq!(bh_replay_keyframes(c, 1), 1);
        let mut slices = 0;
        loop {
            let result = bh_replay_seek_toward(c, 2_900, 250, &mut snapshot);
            assert!(result == 1 || result == 2);
            assert!(snapshot_bytes(c) == expected[snapshot.player.tick as usize], "slice at {}", snapshot.player.tick);
            slices += 1;
            if result == 1 {
                break;
            }
        }
        assert_eq!((snapshot.player.tick, slices), (2_900, 12));
        assert_eq!(bh_replay_seek_toward(c, 3_001, 250, &mut snapshot), 0);
        bh_destroy(c);
        // Played straight through without asking, a replay keeps no keyframes.
        assert_eq!(bh_replay_seek(reference, TICKS as u32, &mut snapshot), 1);
        assert_eq!((*reference).map.as_ref().unwrap().playback.as_ref().unwrap().keyframes.len(), 0);
        bh_destroy(reference);
    }
}

#[test]
fn replay_checkpoint_mismatch_still_stops_playback_at_its_tick() {
    let fixture = Fixture::new();
    let map = fixture.file("ground.bsp", &ground_bsp(&[]));
    unsafe {
        let replay = moving_replay(&fixture, &map, 500);
        let c = bh_create();
        assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1);
        assert_eq!(bh_replay_load(c, replay.as_ptr()), 1);
        assert_eq!(bh_replay_keyframes(c, 1), 1);
        let playback = (*c).map.as_mut().unwrap().playback.as_mut().unwrap();
        let checkpoint = playback.data.checkpoints.iter_mut().find(|c| c.0 == 301).unwrap();
        checkpoint.1[0] += 1.0;
        let mut snapshot = BhSnapshot::default();
        assert_eq!(bh_replay_seek(c, 300, &mut snapshot), 1);
        assert_eq!(bh_replay_seek(c, 400, &mut snapshot), 0);
        let error = std::ffi::CStr::from_ptr(bh_last_error(c)).to_str().unwrap();
        assert_eq!(error, "replay checkpoint mismatch at tick 301");
        // From a keyframe before it, the same tick fails again.
        assert_eq!(bh_replay_seek(c, 450, &mut snapshot), 0);
        assert_eq!(bh_replay_seek(c, 250, &mut snapshot), 1);
        bh_destroy(c);
    }
}

#[test]
fn ghost_event_cursor_matches_events_tick_by_tick() {
    let event = |tick, kind| replay::CosmeticEvent { tick, kind };
    let cosmetic = [event(0, 1), event(2, 1), event(2, 2), event(5, 1), event(9, 2)];
    let inspect = [event(0, 3), event(1, 1), event(3, 4), event(3, 2), event(4, 3), event(4, 1), event(8, 4)];
    let mut cursor = replay::EventCursor::new(&cosmetic, &inspect);
    for tick in 0..12 {
        let expected = replay::events(&cosmetic, &inspect, tick.max(1) - 1, tick);
        assert_eq!(cursor.at(tick), expected, "tick {tick}");
    }
}

/// What a ghost stream hands its sink, kept for checking.
#[derive(Default)]
struct Streamed {
    frames: Vec<BhGhostFrame>,
    events: Vec<BhReplayEvents>,
}

unsafe extern "C" fn keep_streamed(
    data: *mut std::ffi::c_void,
    frame: *const BhGhostFrame,
    events: *const BhReplayEvents,
) -> std::ffi::c_int {
    unsafe {
        let streamed = &mut *data.cast::<Streamed>();
        streamed.frames.push(*frame);
        streamed.events.push(*events);
    }
    1
}

unsafe fn stream_ghost(c: *mut BhContext, replay: &CString) -> (Streamed, serde_json::Value) {
    let mut streamed = Streamed::default();
    let mut bytes = 0;
    unsafe {
        let info = bh_ghost_stream(
            c,
            replay.as_ptr(),
            None,
            ptr::null_mut(),
            Some(keep_streamed),
            (&mut streamed as *mut Streamed).cast(),
            &mut bytes,
        );
        assert!(!info.is_null(), "{:?}", std::ffi::CStr::from_ptr(bh_last_error(c)));
        let info = serde_json::from_slice(std::slice::from_raw_parts(info.cast::<u8>(), bytes)).unwrap();
        (streamed, info)
    }
}

#[test]
fn streamed_ghost_matches_a_loaded_ghost_and_keeps_nothing() {
    let fixture = Fixture::new();
    let map = fixture.file("ground.bsp", &ground_bsp(&[]));
    unsafe {
        let replay = moving_replay(&fixture, &map, 2_000);
        let c = bh_create();
        assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1);
        let handle = bh_ghost_load(c, replay.as_ptr());
        assert_ne!(handle, 0);
        let (streamed, info) = stream_ghost(c, &replay);
        assert_eq!(streamed.frames.len(), 2_001);
        for (tick, (frame, events)) in streamed.frames.iter().zip(&streamed.events).enumerate() {
            let mut loaded = BhGhostFrame::default();
            assert_eq!(bh_ghost_frame(c, handle, tick as u32, &mut loaded), 1);
            assert_eq!(format!("{frame:?}"), format!("{loaded:?}"), "frame {tick}");
            let mut expected = BhReplayEvents::default();
            let from = (tick as u32).max(1) - 1;
            assert_eq!(bh_ghost_events(c, handle, from, tick as u32, &mut expected), 1);
            assert_eq!(*events, expected, "events at {tick}");
        }
        let mut count = 0;
        let loaded_info = bh_ghost_info(c, handle, &mut count);
        let loaded_info: serde_json::Value =
            serde_json::from_slice(std::slice::from_raw_parts(loaded_info.cast::<u8>(), count)).unwrap();
        assert_eq!(info, loaded_info);
        // The stream left no ghost behind: only the loaded one holds a handle.
        assert_eq!((*c).map.as_ref().unwrap().ghosts.iter().flatten().count(), 1);
        bh_destroy(c);
    }
}

/// A minute in a debug build: `cargo test --release -p bunnyhop-native-bridge streamed_ghost -- --ignored`.
#[test]
#[ignore]
fn streamed_ghost_goes_past_the_loaded_ghost_limit() {
    let ticks = segments::MAX_LOG_TICKS as u64 + 100;
    let fixture = Fixture::new();
    let map = fixture.file("ground.bsp", &ground_bsp(&[]));
    unsafe {
        let replay = moving_replay(&fixture, &map, ticks);
        let c = bh_create();
        assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1);
        assert_eq!(bh_ghost_load(c, replay.as_ptr()), 0);
        let (streamed, info) = stream_ghost(c, &replay);
        assert_eq!((streamed.frames.len() as u64, info["totalTicks"].as_u64()), (ticks + 1, Some(ticks)));
        bh_destroy(c);
    }
}

fn last_error(c: *mut BhContext) -> String {
    unsafe { std::ffi::CStr::from_ptr(bh_last_error(c)).to_string_lossy().into_owned() }
}

unsafe fn replay_info(c: *mut BhContext) -> serde_json::Value {
    let mut bytes = 0;
    unsafe {
        let raw = bh_replay_info(c, &mut bytes);
        serde_json::from_slice(std::slice::from_raw_parts(raw.cast::<u8>(), bytes)).unwrap()
    }
}

/// A style from a newer website: its replay is refused in words, and what is on screen plays on.
#[test]
fn a_replay_in_an_unknown_style_is_refused_and_leaves_the_game_as_it_was() {
    const TICKS: u64 = 100;
    const KNOWN: &[u8] = b"\x07autohop";
    const UNKNOWN: &[u8] = b"\x07sprints";
    let fixture = Fixture::new();
    let map = fixture.file("ground.bsp", &ground_bsp(&[]));
    unsafe {
        let known = moving_replay(&fixture, &map, TICKS);
        let mut raw = Vec::new();
        let packed = std::fs::read(known.to_str().unwrap()).unwrap();
        std::io::Read::read_to_end(&mut flate2::read::GzDecoder::new(packed.as_slice()), &mut raw).unwrap();
        let at = raw.windows(KNOWN.len()).position(|bytes| bytes == KNOWN).expect("the header names the style");
        raw[at..at + UNKNOWN.len()].copy_from_slice(UNKNOWN);
        let unknown = fixture.file("newer.bhr", &raw);

        let c = bh_create();
        assert_eq!(bh_load_map(c, map.as_ptr(), ptr::null()), 1);
        assert_eq!(bh_replay_load(c, known.as_ptr()), 1);
        let mut snapshot = BhSnapshot::default();
        assert_eq!(bh_replay_seek(c, 50, &mut snapshot), 1);
        let before = snapshot_bytes(c);
        let mut bytes = 0;
        assert!(bh_replay_header(c, unknown.as_ptr(), &mut bytes).is_null());
        assert!(last_error(c).contains("needs a newer version of the game"), "{}", last_error(c));
        assert_eq!(bh_replay_load_watch(c, unknown.as_ptr()), 0);
        assert_eq!(bh_ghost_load(c, unknown.as_ptr()), 0);
        assert!(snapshot_bytes(c) == before, "the replay on screen stays where it was");
        assert_eq!(bh_replay_step(c, &mut snapshot), 1);
        bh_destroy(c);
    }
}

/// Every edit of a map changed its digest and refused all older ghosts and replays on native. The viewer and ghosts
/// now re-simulate them on the current build, as the website does: an edit that leaves the world alone (here a file
/// added to the pak) plays exactly as before.
#[test]
fn ghosts_and_the_viewer_play_a_replay_from_another_build_of_the_map() {
    const TICKS: u64 = 600;
    let fixture = Fixture::new();
    let recorded_on = fixture.file("ground.bsp", &ground_bsp(&[]));
    let edited = fixture.file("edited.bsp", &ground_bsp(&zip_files(&[("readme.txt", b"edited")])));
    unsafe {
        let replay = moving_replay(&fixture, &recorded_on, TICKS);
        let same = bh_create();
        let other = bh_create();
        assert_eq!(bh_load_map(same, recorded_on.as_ptr(), ptr::null()), 1);
        assert_eq!(bh_load_map(other, edited.as_ptr(), ptr::null()), 1);
        assert_ne!(
            (*same).map.as_ref().unwrap().map_sha256,
            (*other).map.as_ref().unwrap().map_sha256
        );
        assert_eq!(bh_replay_load(same, replay.as_ptr()), 1);
        assert_eq!(bh_replay_load_watch(other, replay.as_ptr()), 1);
        assert_eq!(replay_info(same).get("differentBuild"), None);
        assert_eq!(replay_info(other)["differentBuild"], true);
        let mut snapshot = BhSnapshot::default();
        assert_eq!(bh_replay_seek(same, 0, &mut snapshot), 1);
        assert_eq!(bh_replay_seek(other, 0, &mut snapshot), 1);
        for tick in 0..TICKS {
            assert_eq!(bh_replay_step(same, &mut snapshot), 1);
            assert_eq!(bh_replay_step(other, &mut snapshot), 1, "tick {tick}: {}", last_error(other));
            assert!(snapshot_bytes(same) == snapshot_bytes(other), "tick {tick}");
        }
        // The same replay as a ghost and a comparison stream: same frames, and its info says it's another build.
        let own = bh_ghost_load(same, replay.as_ptr());
        let foreign = bh_ghost_load(other, replay.as_ptr());
        assert!(own != 0 && foreign != 0, "{}", last_error(other));
        for tick in [0, 1, 299, 300, 600] {
            let (mut a, mut b) = (BhGhostFrame::default(), BhGhostFrame::default());
            assert_eq!(bh_ghost_frame(same, own, tick, &mut a), 1);
            assert_eq!(bh_ghost_frame(other, foreign, tick, &mut b), 1);
            assert_eq!(format!("{a:?}"), format!("{b:?}"), "ghost frame {tick}");
        }
        let (streamed, info) = stream_ghost(other, &replay);
        assert_eq!(streamed.frames.len(), TICKS as usize + 1);
        assert_eq!(info["differentBuild"], true);
        bh_destroy(same);
        bh_destroy(other);
    }
}

/// The other side of the line: when the edit moved the world, the viewer stops with a plain line at the first
/// checkpoint that differs and the ghost is dropped. And only the viewer and ghosts relax the check: the plain load
/// (scores, copy start, exports) still refuses another build, and a watched one never continues as practice.
#[test]
fn a_replay_from_another_build_stops_where_it_desyncs_and_stays_watch_only() {
    let fixture = Fixture::new();
    let recorded_on = fixture.file("ground.bsp", &ground_bsp(&[]));
    let edited = fixture.file("edited.bsp", &ground_bsp(&zip_files(&[("readme.txt", b"edited")])));
    let no_floor = fixture.file("no-floor.bsp", &bsp(&[]));
    unsafe {
        let replay = moving_replay(&fixture, &recorded_on, 600);
        let c = bh_create();
        assert_eq!(bh_load_map(c, edited.as_ptr(), ptr::null()), 1);
        assert_eq!(bh_replay_load(c, replay.as_ptr()), 0);
        assert_eq!(last_error(c), "replay BSP digest mismatch");
        assert_eq!(bh_replay_load_watch(c, replay.as_ptr()), 1);
        let mut snapshot = BhSnapshot::default();
        assert_eq!(bh_replay_seek(c, 250, &mut snapshot), 1);
        assert_eq!(bh_practice_from_replay(c, c"autohop".as_ptr()), 0);
        assert_eq!(last_error(c), "a replay from another build of this map is watch-only");
        bh_destroy(c);

        let c = bh_create();
        assert_eq!(bh_load_map(c, no_floor.as_ptr(), ptr::null()), 1);
        assert_eq!(bh_replay_load_watch(c, replay.as_ptr()), 1);
        assert_eq!(bh_replay_seek(c, 600, &mut snapshot), 0);
        let error = last_error(c);
        let line = ": this build of the map doesn't reproduce the recording exactly.";
        assert!(error.starts_with("Desync at tick ") && error.ends_with(line), "{error}");
        assert_eq!(bh_ghost_load(c, replay.as_ptr()), 0);
        assert_eq!(last_error(c), replay::GHOST_DESYNC);
        bh_destroy(c);
    }
}
