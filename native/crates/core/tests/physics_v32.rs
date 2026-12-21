//! Physics v32 (research/PHYSICS-32.md). Maps are gitignored; each test skips (with a note) when its map is absent.
//!
//! A filter_activator_name without a `filtername` matches an entity without a targetname, as CS:S's `NamesMatch` does, on
//! the reviewed builds in `game/map_fixes.rs` `EMPTY_FILTER_NAME_V32`. The runs below are the ones the real CS:S server ran
//! (tools/parity, 2026-12-21); the expected values are its own.

use bunnyhop_core::game::{
    EVENT_TELEPORTED, IN_JUMP, PHYSICS_LATEST, PHYSICS_V31, PHYSICS_V32, map_build_digest_v25, map_empty_filter_name_v32_for,
    map_empty_filter_name_v32_table, map_entity_fingerprint,
};
use bunnyhop_core::{Cmd, Game, Settings};

fn load(name: &str, version: u32) -> Option<Game> {
    let path = bunnyhop_core::test_maps::map(name)?;
    let mut game = bunnyhop_core::content::load_game(&path).unwrap();
    game.set_settings(Settings { physics_version: version, ..Settings::css_bhop() });
    game.reset();
    Some(game)
}

/// Walk `ticks` ticks towards `yaw`; the ticks that teleported.
fn walk(game: &mut Game, yaw: f32, ticks: usize) -> Vec<usize> {
    (0..ticks)
        .filter(|_| {
            game.events = 0;
            game.step(Cmd { forward: 400.0, yaw, ..Cmd::default() }).unwrap();
            game.events & EVENT_TELEPORTED != 0
        })
        .collect()
}

fn stand_at(game: &mut Game, position: [f32; 3], name: &str) {
    game.reset();
    game.state.position = position;
    game.state.velocity = [0.0; 3];
    game.state.ground = None;
    game.player_name = name.to_string();
}

fn assert_near(actual: [f32; 3], expected: [f32; 3], within: f32) {
    assert!(actual.iter().zip(expected).all(|(a, e)| (a - e).abs() <= within), "{actual:?}, srcds {expected:?}");
}

#[test]
fn v32_is_the_latest() {
    assert_eq!(PHYSICS_LATEST, PHYSICS_V32);
}

/// The table holds exact builds: the full parse and the verifier's lean parse both match their own row.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn every_row_matches_its_build() {
    for map in map_empty_filter_name_v32_table() {
        let Some(path) = bunnyhop_core::test_maps::map(map) else { continue };
        let bsp = bunnyhop_core::parse_bsp(&std::fs::read(path).unwrap()).unwrap();
        for full in [true, false] {
            let list = bunnyhop_core::physics::entity_list_with_outputs(&bsp, full);
            eprintln!("{map} {:08x} {}", map_entity_fingerprint(&list.entities), map_build_digest_v25(&bsp, &list));
            assert_eq!(map_empty_filter_name_v32_for(&bsp, &list), Some(map), "{map} full {full}");
        }
        let mut edited = bunnyhop_core::physics::entity_list_with_outputs(&bsp, true);
        edited.outputs.iter_mut().find_map(|o| o.first_mut()).unwrap().delay += 0.125;
        assert_eq!(map_empty_filter_name_v32_for(&bsp, &edited), None, "{map}: an edited build gets no v32 behaviour");
    }
}

/// bhop_pym's start: walk out of the room. `*65` (negated empty filter) sends everyone back before v32. On v32, as on
/// srcds, the unnamed player walks through it into the push `*1`, which names them `test` and throws them at the course.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn pym_start_lets_an_unnamed_player_out_from_v32() {
    let Some(mut game) = load("bhop_pym", PHYSICS_V31) else { return };
    stand_at(&mut game, [7472.0, 3360.0, 4434.0], "");
    assert_eq!(walk(&mut game, 270.0, 200).len(), 1, "v31: sent back at the wall");

    let mut game = load("bhop_pym", PHYSICS_V32).unwrap();
    stand_at(&mut game, [7472.0, 3360.0, 4434.0], "");
    assert_eq!(walk(&mut game, 270.0, 200), Vec::<usize>::new(), "v32: no teleport on the way out");
    assert_eq!(game.player_name, "test");
    assert_near(game.state.position, [7472.0, 2135.1, 4314.0], 0.1);
    assert!((game.state.velocity[1] + 1564.0).abs() < 1.0, "{:?}", game.state.velocity);
}

/// The guard on the start booster still works: a player it already named `test` who comes back is sent to the start, where
/// the name is cleared.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn pym_start_booster_guard_still_sends_a_named_player_back() {
    for version in [PHYSICS_V31, PHYSICS_V32] {
        let Some(mut game) = load("bhop_pym", version) else { return };
        stand_at(&mut game, [7472.0, 2800.0, 4500.0], "");
        game.state.velocity = [0.0, 3000.0, 0.0];
        let sent = walk(&mut game, 90.0, 300);
        assert_eq!(game.player_name, "", "v{version}");
        if version == PHYSICS_V32 {
            assert_eq!(sent, [10]);
            assert_near(game.state.position, [7472.0, 3568.0, 4416.0], 0.1);
        }
    }
}

/// Stage 4's two gates. Leaving the respawn needs `*136` to let an unnamed player by; `*102`, further on, is there to send
/// back whoever skipped the stage (still unnamed), which it never did before v32.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn pym_stage_4_gates_read_an_unnamed_player_from_v32() {
    let respawn = [7024.0, -4416.0, -3632.0];
    let Some(mut game) = load("bhop_pym", PHYSICS_V31) else { return };
    stand_at(&mut game, respawn, "");
    assert!(!walk(&mut game, 180.0, 300).is_empty(), "v31: the respawn loops");
    stand_at(&mut game, [200.0, 1360.0, -2832.0], "");
    game.state.velocity = [-1000.0, 0.0, 200.0];
    assert!(walk(&mut game, 180.0, 16).is_empty(), "v31: the skip gate is dead");

    let mut game = load("bhop_pym", PHYSICS_V32).unwrap();
    stand_at(&mut game, respawn, "");
    assert_eq!(walk(&mut game, 180.0, 300), Vec::<usize>::new());
    assert_eq!(game.player_name, "canpass_s4_0");
    assert_near(game.state.position, [4456.3, -4416.0, -4240.0], 0.1);

    stand_at(&mut game, [200.0, 1360.0, -2832.0], "");
    game.state.velocity = [-1000.0, 0.0, 200.0];
    assert_eq!(walk(&mut game, 180.0, 16), [15], "v32: an unnamed player is sent back to stage 4");
    assert_near(game.state.position, respawn, 0.1);

    // Going back through the respawn's own wall with the stage's name on is still refused.
    stand_at(&mut game, [6560.0, -4440.0, -3300.0], "canpass_s4_0");
    game.state.velocity = [400.0, 0.0, 200.0];
    assert_eq!(walk(&mut game, 0.0, 300), [15]);
    assert_near(game.state.position, [7280.0, -4416.0, -3968.0], 0.1);
}

/// bhop_kotodama2's bonus booster: the room `*23` sent everyone to the start of the map on the way down. On v32, as on srcds,
/// the first visit reaches the pad and is thrown out; leaving names the player `cannot`, so falling back in is refused.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn kotodama2_bonus_booster_takes_one_visit_from_v32() {
    let start = [-1360.0, 5744.0, -320.0];
    let drop = |version| {
        let mut game = load("bhop_kotodama2", version)?;
        stand_at(&mut game, [1900.0, 4000.0, -1000.0], "");
        game.state.velocity = [-100.0, -100.0, 0.0];
        Some(game)
    };
    let hold_jump = Cmd { buttons: IN_JUMP, yaw: 270.0, ..Cmd::default() };
    let run = |game: &mut Game| {
        let mut top = f32::MIN;
        for tick in 1..=600 {
            game.events = 0;
            game.step(hold_jump).unwrap();
            if game.events & EVENT_TELEPORTED != 0 {
                return (tick, top);
            }
            if tick > 133 {
                top = top.max(game.state.position[2]);
            }
        }
        (0, top)
    };
    let Some(mut game) = drop(PHYSICS_V31) else { return };
    assert_eq!(run(&mut game).0, 68, "v31: sent to the start before the pad");

    let mut game = drop(PHYSICS_V32).unwrap();
    let (tick, top) = run(&mut game);
    // srcds: thrown to about z -65, refused at command 504 (one later here: v25's 1.5 u jump offset).
    assert!((504..=505).contains(&tick) && top > -120.0, "{tick} {top}");
    assert_eq!(game.player_name, "cannot");
    assert_near(game.state.position, start, 0.1);
}

/// A map outside the table keeps its v31 behaviour: bhop_apathy's start sits inside a trigger that sends unnamed players to
/// the lobby, and a restart here clears the name.
#[cfg_attr(ci, ignore = "map library")]
#[test]
fn an_unlisted_map_plays_as_on_v31() {
    let Some(mut old) = load("bhop_apathy", PHYSICS_V31) else { return };
    let mut new = load("bhop_apathy", PHYSICS_V32).unwrap();
    for tick in 0..600 {
        let cmd = Cmd { forward: 400.0, yaw: (tick / 100 * 60) as f32, buttons: if tick % 3 == 0 { IN_JUMP } else { 0 }, ..Cmd::default() };
        old.step(cmd).unwrap();
        new.step(cmd).unwrap();
        assert_eq!((old.state.position, old.state.velocity, old.events), (new.state.position, new.state.velocity, new.events), "tick {tick}");
    }
}
