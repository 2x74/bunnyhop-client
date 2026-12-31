#include "preferences.hpp"
#include "options.hpp"
#include "startup.hpp"
#include "startup_display.hpp"
#include "bunnyhop_native.h"
#include "native_input.hpp"
#include "mouse_diagnostics.hpp"
#include "raw_keyboard.hpp"
#include "input_backend.hpp"
#include "input_timeline.hpp"
#include "run_length.hpp"
#include "run_session.hpp"
#include "run_history.hpp"
#include "split_book.hpp"
#include "game_session.hpp"
#include "base64.hpp"
#include "replay_practice.hpp"
#include "ghost_actors.hpp"
#include "race_ghost_imports.hpp"
#include "video_request.hpp"
#include "display_defaults.hpp"
#include "json_file_writer.hpp"
#include "diagnostics_report.hpp"
#include "frame_pacing.hpp"
#include "gl_error_check.hpp"
#include "still_encoder.hpp"
#include "native_math.hpp"
#include "menu_webview.hpp"
#include "menu_reload.hpp"
#include "online.hpp"
#include "renderer.hpp"
#include "console_bind_host.hpp"
#include "replay_player.hpp"
#include "menu_backdrop.hpp"
#include "loadout_preview_service.hpp"
#include "avatar_service.hpp"
#include "menu_gamepad.hpp"
#include "hud.hpp"
#include "hud_frame.hpp"
#include "finish_card.hpp"
#include "hud_editor.hpp"
#include "hud_demo.hpp"
#include "capabilities.hpp"
#include "practice_controller.hpp"
#include "stage_zones.hpp"
#include "practice_segmented.hpp"
#include "tas_play.hpp"
#include "kept_checkpoints.hpp"
#include "practice_mode.hpp"
#include "knife_pool.hpp"
#include "leave_hold.hpp"
#include "native_chat.hpp"
#include "sniper_zoom.hpp"
#include "activity.hpp"
#include "weapon_menu.hpp"
#include "start_point.hpp"
#include "copy_start.hpp"
#include "restart_placement.hpp"
#include "track_style_switch.hpp"
#include "run_timing.hpp"
#include "weapon_commands.hpp"
#include "eye_clearance.hpp"
#include "stair_camera.hpp"
#include "replay_camera.hpp"
#include "third_person_events.hpp"
#include "replay_controls.hpp"
#include "render_menu_contracts.hpp"
#include "render_capabilities.hpp"
#include "map_download.hpp"
#include "map_preparation.hpp"
#include "crash_note.hpp"
#include "native_log.hpp"
#include "frame_log.hpp"
#include "native_log_sdl.hpp"
#include "ssj.hpp"
#include "strafe_trainer.hpp"
#include "audio.hpp"
#include "map_audio.hpp"
#include "client_util.hpp"
#include "saved_style.hpp"
#include "run_vault.hpp"
#include "replay_library.hpp"
#include "menu_state.hpp"
#include "menu_room_state.hpp"
#include "map_prefetch.hpp"
#include "recoverable_action.hpp"
#include "app_identity.hpp"
#include "room_state.hpp"
#include "room_bridge.hpp"
#include "spectate_hud.hpp"
#include "run_guard.hpp"
#include "voice_load.hpp"
#include "room_modes.hpp"
#include "tutorial_runner.hpp"
#include "discord_rpc.hpp"
#include "data_location.hpp"
#include "relaunch.hpp"
#include "update_host.hpp"
#include "video_capture.hpp"
#include "video_worker.hpp"
#include "client_smoke.hpp"
#include "runtime_smoke.hpp"
#include "window_sdl.hpp"
#include "window_mode_driver.hpp"
#include "display_catalog.hpp"
#include "display_check.hpp"
#include "display_mode_tryout.hpp"
#include "hud_area.hpp"
#include "console_host.hpp"
#include "low_latency.hpp"
#include "play_priority.hpp"
#include "menu_scripts.hpp"
#include "menu_files.hpp"
#include "pending_uploads.hpp"
#include "sky_library.hpp"
#include "menu_messages.hpp"
#include "budget_script.hpp"
#include "process_memory.hpp"
#include "idle_redraw.hpp"
#include "free_cameras.hpp"
#include "menu_cursor.hpp"
#include "numbered_menus.hpp"
#include "paint_store.hpp"
#include <SDL3/SDL.h>
#include <SDL3/SDL_opengl.h>
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <filesystem>
#include <future>
#include <iostream>
#include <unordered_map>
#include <limits>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <stdexcept>
#include <sstream>
#include <string>
#include <thread>
#include <unordered_map>
#include <utility>
#include <vector>

namespace {

void require(bool ok, BhContext *ctx, const char *operation) {
    if (!ok) {
        const char *error = bh_last_error(ctx);
        throw std::runtime_error(std::string(operation) + ": " + (error && *error ? error : "native core failed"));
    }
}

// Settings -> Game data: set by "Move now"; main() starts a fresh copy once run()
// has returned and every file in the old data folder is closed.
static bool relaunch_requested = false;

// Settings -> Updates -> "Restart to update": main() starts the update helper with this plan once run() returned.
static std::optional<std::filesystem::path> update_plan;

// The system folder picker answers on its own schedule (possibly another thread);
// static so a late answer during shutdown never lands in freed memory.
struct DataFolderPicker {
    std::mutex m;
    bool open = false, done = false;
    std::optional<std::string> result;
    std::string error;
};

static DataFolderPicker data_picker;

static void data_folder_picked(void *userdata, const char *const *files, int) {
    auto *picker = static_cast<DataFolderPicker *>(userdata);
    std::lock_guard lock(picker->m);
    picker->open = false;
    picker->done = true;
    if (!files)
        picker->error = SDL_GetError();
    else if (files[0])
        picker->result = files[0];
}

int run(const native::Options &opt) {
    if (bh_abi_version() != 1) throw std::runtime_error("Unsupported native core ABI version");
    if (!bh_v29_check_abi(BH_V29_ABI_VERSION, sizeof(BhRecordOptionsV29), sizeof(BhTimingSegmentV2))) {
        throw std::runtime_error("Unsupported native v29 ABI layout");
    }
    BhSettings settings{};
    bh_default_settings(&settings);
    const double dt = settings.tick_interval;
    if (!std::isfinite(dt) || dt <= 0 || dt > .1) throw std::runtime_error("Invalid core tick interval");
    BhState curr{}, prev{};
    native::Input input;
    input.set_sensitivity(opt.sensitivity);
    native::SdlSession sdl;
    const auto assets = native::resource("native-assets", BUNNYHOP_NATIVE_ASSET_ROOT);
    const auto menu_path = opt.menu_html == BUNNYHOP_MENU_HTML ? native::resource("menu.html", opt.menu_html)
                                                               : native::data_location::from_utf8(opt.menu_html);
    const auto manifest_path = native::resource("native-manifest.json", BUNNYHOP_NATIVE_MANIFEST);
    // Hashes 150 MB, which fits beside opening the window.
    auto checked_identity = std::async(std::launch::async, [&] {
        return native::load_release_identity(manifest_path, menu_path, assets);
    });
    auto window_and_gl = native::create_window_and_gl(opt);
    auto &window = window_and_gl.window;
    native::Gl gl;
    gl.load();
    native::FramePacer<native::Gl> frame_pacer;
    // Feedback context (the menu's "Attach game info"): the GPU the game draws with, not the menu web view's.
    const std::string gpu_renderer = [&] {
        const auto *name = gl.GetString(GL_RENDERER);
        return name ? std::string(reinterpret_cast<const char *>(name)) : std::string();
    }();
    native::NativeHud hud(gl, assets);
    native::HudLayoutEditor hud_editor;
    native::HudDemoState hud_demo;
    std::vector<std::string> hud_editor_bind;
    native::MenuGamepad menu_gamepad;
    std::unique_ptr<LoadoutPreviewService> loadout_preview;
    if (!opt.no_menu) {
        try {
            loadout_preview = std::make_unique<LoadoutPreviewService>(assets);
        } catch (const std::exception &error) {
            std::cerr << "Loadout preview: " << error.what() << '\n';
        }
    }
    native::avatar::AvatarService avatar_service(gl, assets);
    native::NativeHud::Layout hud_layout;
    // Resolved before the audio device so the custom sound/ and bgm/ folders
    // are known at the point the packs are first applied.
    native::DataMoveDisplay display(window.get(), gl, hud);
    auto data_paths = native::resolve_data_folder(opt, window.get(), display);
    namespace data_location = native::data_location;
    const auto &default_root = data_paths.default_root;
    const auto &cache = data_paths.cache;
    auto &location = data_paths.location;
    const auto &data_startup_notice = data_paths.notice;
    auto &data_unavailable = data_paths.unavailable;
    std::optional<data_location::Choice> data_choice;
    std::string data_notice, last_data_state;
    const auto startup_data = native::initialize_data_directory(cache);
    const auto identity = checked_identity.get();
    const auto *gl_version = gl.GetString(GL_VERSION);
    native::log::open(
            cache,
            native::log_session_header(
                    identity,
                    gpu_renderer + ", OpenGL " + (gl_version ? reinterpret_cast<const char *>(gl_version) : "unknown"),
                    settings.physics,
                    startup_data.settings,
                    window.get(),
                    cache
            )
    );
    native::MapAudio map_audio;
    native::Audio audio(assets, cache, !opt.hidden && (!opt.frames || opt.voice_load));
    audio.set_map_mixer(&map_audio.mixer);
    std::unique_ptr<native::MenuWebView> menu;
    std::string menu_failure;
    native::MenuFiles menu_files(cache);
    native::PendingUploads pending_uploads(cache);
    native::SkyLibrary sky_library(cache);
    const bool wants_menu = !opt.no_menu && (!opt.frames || !opt.menu_smoke.empty());
    if (wants_menu) {
        menu = std::make_unique<native::MenuWebView>(window.get(), native::read_text(menu_path));
        if (!menu->available()) {
            std::cerr << "Menu unavailable: " << menu->error() << '\n';
            menu_failure = menu->error();
            menu.reset();
        }
    }
    if (!menu && opt.map.empty() && opt.online_map.empty())
        throw std::runtime_error("Menus are unavailable on this build; use --map PATH or --online-map NAME");
    native::MapCacheLock lock_cache;
    // Home-screen backdrop: the web map tour over the map the menu picked,
    // from its own native context. Released as soon as a gameplay map loads.
    std::unique_ptr<native::MenuBackdrop> backdrop;
    if (menu)
        backdrop = std::make_unique<native::MenuBackdrop>(
                gl, assets, [&lock_cache, cache](const std::string &id, const std::atomic_bool &cancel) {
                    const auto lock = lock_cache(cancel);
                    native::DownloadLimits limits;
                    limits.bsp = 32 * 1024 * 1024;
                    limits.content_total = 256 * 1024 * 1024;
                    return native::download_map(id, cache, [](const std::string &) {}, &cancel, limits);
                }
        );
    // What the menu was last told: the backdrop source and the map it shows.
    bool menu_reduced_motion = true, backdrop_cut = false, gameplay_backdrop_due = false;
    std::string backdrop_source, backdrop_shown, backdrop_failed, backdrop_png;
    native::StillEncoder still_encoder;
    auto backdrop_clock = std::chrono::steady_clock::now();
    native::MenuSmoke menu_smoke(opt);
    auto &smoke_requested = menu_smoke.requested;
    auto &smoke_pass = menu_smoke.passed;
    bool captured = false, focused = true, running = true, menu_ready = false, resume_wanted = false;
    // Settings and other small JSON files are written off the frame loop.
    native::JsonFileWriter json_writer;
    // +paint marks kept per map across restarts (paint_store.hpp).
    native::PaintStore paint_store(cache / "paint");
    auto preferences = startup_data.settings;
    native::MenuState menu_state;
    native::MenuRoomState room_menu_state;
    const bool first_settings = startup_data.first_settings;
    if (!startup_data.error.empty()) {
        std::cerr << "Settings: " << startup_data.error << '\n';
    }
    if (opt.sensitivity_set) preferences["sensitivity"] = opt.sensitivity;
    native::WindowController window_controller(window.get());
    const bool persist_window = !opt.hidden && !opt.frames && opt.menu_smoke.empty() && opt.runtime_smoke.empty();
    // Recovery: --windowed, or a switch the last session never saw present, starts windowed and keeps it.
    native::DisplayGuard<native::WindowModeDriver> display_guard(cache);
    if (persist_window && display_guard.launch(preferences, opt.windowed)) {
        try {
            native::save_settings(cache / "settings.json", preferences);
        } catch (const std::exception &e) {
            std::cerr << "Settings: " << e.what() << '\n';
        }
    }
    // Keep the display defaults this launch chose (display_defaults.hpp), so the next launch reads the same ones.
    if (first_settings && persist_window) {
        try {
            native::save_settings(cache / "settings.json", preferences);
        } catch (const std::exception &e) {
            std::cerr << "Settings: " << e.what() << '\n';
        }
    }
    std::optional<native::WindowBounds> saved_window;
    if (persist_window) try {
            const auto path = cache / "window-state.json";
            if (std::filesystem::exists(path) && std::filesystem::file_size(path) <= 16384)
                saved_window = native::read_window_bounds(nlohmann::json::parse(native::read_text(path)));
        } catch (const std::exception &e) {
            std::cerr << "Window bounds: " << e.what() << '\n';
        }
    // Exclusive fullscreen is borderless while the menu is open, and nothing
    // changes while the window is minimized (window_modes.hpp).
    native::WindowModeDriver window_modes(window_controller, preferences.value("windowMode", std::string("windowed")));
    if (persist_window) {
        display_guard.watch(window_modes, SDL_GetTicksNS);
        window_modes.launch(preferences, bool(menu), saved_window);
    }
    // Monitors and their modes for Settings → Display, and the ten-second trial of a new exclusive mode.
    native::DisplayCatalog display_catalog;
    display_catalog.refresh(window.get());
    native::DisplayModeTryout display_tryout;
    // Windows: DXGI presentation with Reflex or Anti-Lag 2, and process settings held only while playing.
    native::LowLatencyPresenter low_latency;
    native::LowLatencyControl low_latency_control;
    const auto low_latency_support = low_latency.support(window.get());
    native::PlayPriority play_priority;
    auto prefs = native::Preferences::from_settings(preferences);
    bool window_dirty = false;
    auto window_save_due = std::chrono::steady_clock::now();
    // While borderless/fullscreen, saved_bounds() is the last windowed bounds.
    auto save_window = [&]() {
        if (!persist_window || !prefs.remember_window_bounds) return;
        try {
            if (auto bounds = window_controller.saved_bounds())
                json_writer.write(cache / "window-state.json", native::window_bounds_json(*bounds));
            window_dirty = false;
        } catch (const std::exception &e) {
            std::cerr << "Window bounds: " << e.what() << '\n';
        }
    };
    // The charm and its options (loadout.ts packLoadoutExt), from the menu beside the packed loadout.
    std::string charm_loadout;
    std::string selected_style = opt.style, active_style = opt.style, outfit, packed_loadout,
                ghost_cosmetic = "ghost-default", trail_cosmetic = "trail-none", shape_cosmetic = "shape-ribbon";
    // The style the player last picked starts the next launch too (saved_style.hpp); --style wins for that launch.
    const auto style_path = cache / "style.json";
    if (persist_window && !opt.style_set) try {
            if (std::filesystem::exists(style_path) && std::filesystem::file_size(style_path) <= 4096)
                if (const auto saved = native::read_saved_style(nlohmann::json::parse(native::read_text(style_path))))
                    selected_style = active_style = *saved;
        } catch (const std::exception &e) {
            std::cerr << "Saved style: " << e.what() << '\n';
        }
    auto remember_style = [&] {
        if (persist_window) json_writer.write(style_path, native::saved_style_json(selected_style));
    };
    std::optional<native_render::Glow> player_glow;
    // The equipped loadout holding the knife pool's pick: what the viewmodel, your bunny and the replay trailer show.
    native::HeldKnife held_knife;
    auto next_knife_event = native::KnifePoolEvent::restart;
    const auto room_bridge_owner = std::make_unique<native::RoomBridge>();
    auto &room_bridge = *room_bridge_owner;
    auto &room = room_bridge.room;
    room_bridge.enable_voice(!opt.hidden && (!opt.frames || opt.voice_load), opt.voice_load.has_value());
    const auto voice_load =
            opt.voice_load ? std::make_unique<native::VoiceLoad>(room_bridge, *opt.voice_load) : nullptr;
    auto &room_modes = room_bridge.room_modes;
    auto &observed_spectator = room_bridge.observed_spectator;
    auto epoch_ms = []() {
        return std::chrono::duration<double, std::milli>(std::chrono::system_clock::now().time_since_epoch()).count();
    };
    auto &room_events = room_bridge.room_events;
    uint32_t active_track = 0;
    native::GhostSlots ghosts;
    native::RaceGhostImports race_ghost_imports;
    native::GhostCompare ghost_compare;
    unsigned pending_ghost_slot = 0;
    std::string pending_replay, pending_action, score_notice;
    std::optional<double> known_world_record;
    uint64_t world_record_generation = ~uint64_t(0);
    nlohmann::json replay_list = nlohmann::json::array();
    native::ReplayPlayer viewer;
    bool pending_full_recording = false;
    native::GameSession game(viewer.camera);
    auto &core = game.core;
    auto &renderer = game.renderer;
    auto &map_id = game.map_id;
    auto &replay_compare = game.replay_compare;
    auto &replay_timeline = game.replay_timeline;
    auto &replay_compare_import = game.replay_compare_import;
    native::GraphicsMenuPacer graphics_menu_pacer;
    native::IdleRedraw idle_redraw;
    native::GlErrorCheck gl_error_check;
    native::GraphicsFailures graphics_failures;
    auto &video = game.video;
    native::ReplayCamera third_camera;
    auto &video_music_catalog = video.music_catalog;
    auto stop_camera_preparation = std::bind_front(&native::VideoController::cancel_preparation, &video);
    auto video_state = std::bind_front(&native::VideoController::state, &video);
    double display_fps = 0;
    native::TutorialRunner tutorial_runner;
    tutorial_runner.load_progress(cache);
    std::string pending_tutorial = opt.tutorial_lesson;
    bool pending_tutorial_demo = opt.tutorial_demo;
    std::function<void(const std::string &, bool)> start_tutorial;
    // Keys as last polled (actions, turnbinds, overlays). Timed ticks use their own key state (input.queue.keys).
    std::set<std::string> held_codes;
    native::InputTimeline input_timeline;
    native::ConsoleBindQueue console_binds;
    std::unordered_map<std::string, unsigned> console_holds;
    std::unordered_map<std::string, std::string> active_command_binds;
    auto command_hold_bits = [&]() {
        uint32_t bits = console_binds.bits();
        for (const auto &[action, count] : console_holds)
            if (count) bits |= native::movement_bit(action);
        return bits;
    };
    auto refresh_command_holds = [&]() {
        const uint32_t bits = command_hold_bits();
        input_timeline.set_command_held(bits);
        input.held = input_timeline.binds().held(held_codes) | bits;
    };
    native::FrameDiagnostics frame_diagnostics;
    native::FrameLog frame_log(native::log::write, !opt.budget_script.empty());
    native::TurnSettings configured_turns;
    native::RunRecorder recorder;
    native::TasPlay tas;
    native::MenuHandover menu_handover;
    native::PracticeSegmented practice_segmented;
    native::RunLength run_length(bh_record_ranked_commands());
    auto &discord_settings = room_bridge.discord_settings;
    const char *video_driver = SDL_GetCurrentVideoDriver();
    input_timeline.configure_stamps(video_driver ? video_driver : "");
    native::InputBackend input_backend(video_driver ? video_driver : "");
    native::Chat chat;
    native::RestartGuard restart_guard;
    native::AskAgain spectate_again;
    native::WatchedHud watched_hud;
    native::AutoRestart auto_restart;
    native::FinishCard finish_card;
    native::RacePicker race_picker;
    native::StartPoints start_points;
    native::KeptCheckpoints kept_checkpoints;
    // Smoke and frame-count runs neither read nor write kept checkpoints (their lists live in memory only).
    if (opt.runtime_smoke.empty() && !opt.frames) kept_checkpoints.open(cache / "checkpoints.json");
    native::CopyStartImports copy_starts;
    native::KeptWeapons kept_weapons;
    third_camera.set_mode("chase");
    native_render::ThirdPersonEvents third_person_events;
    native::Input camera_controls;
    native::SniperZoom scope;
    native::NativeWeaponMenu gun_menu;
    native::LookMenu look_menu;
    native::NativeTriggerMenu trigger_menu;
    native::FreeCameras free_cameras;
    const native::FreeLookInput free_look_input{input_timeline, input, held_codes};
    bool third_person = false, flashlight = false, show_scores = false;
    try {
        const auto path = cache / "start-points.json";
        if (std::filesystem::exists(path) && std::filesystem::file_size(path) <= 1024 * 1024)
            start_points.load(nlohmann::json::parse(native::read_text(path)));
    } catch (const std::exception &e) {
        std::cerr << "Start points: " << e.what() << '\n';
    }
    // Settings, Viewmodel, Movement feel: the optional hard-landing camera settle and speed FOV (live play only).
    native_vm::EyeCamera eye_camera;
    // cl_smoothstairs, same section: the eye glides over walked steps (live play only).
    native::StairCamera stair_camera;
    native::SpectateStairs spectate_stairs;
    // The style being played may have a sensitivity of its own: it comes with the restart into the style, never during
    // a run.
    const auto apply_sensitivity = [&]() {
        input_timeline.set_sensitivity(input, prefs.sensitivity_in(active_style));
        camera_controls.set_sensitivity(input.sensitivity);
    };
    auto apply_preferences = [&]() {
        prefs = native::Preferences::from_settings(preferences);
        tas.settings(preferences);
        eye_camera.configure(
                preferences.at("viewmodelLandSettle").get<bool>(), preferences.at("viewmodelSpeedFov").get<bool>()
        );
        stair_camera.configure(preferences.at("viewmodelSmoothStairs").get<bool>());
        viewer.smooth_stairs = preferences.at("viewmodelSmoothStairs").get<bool>();
        spectate_stairs.configure(preferences.at("viewmodelSmoothStairs").get<bool>());
        discord_settings = native::discord::settings_from(preferences);
        room_bridge.voice().settings(preferences);
        menu_state.settings_changed();
        graphics_menu_pacer.settings(preferences);
        flashlight = preferences.value("graphicsFlashlight", false);
        if (backdrop) backdrop->graphics_settings(preferences);
        hud_layout.clear();
        apply_sensitivity();
        input_timeline.set_mouse_scales(input, prefs.m_yaw, prefs.m_pitch);
        input.vertical_sensitivity = prefs.vertical_sensitivity;
        input.separate_vertical = prefs.separate_vertical;
        input.invert_y = prefs.invert_y;
        input_timeline.rebuild_binds(preferences.at("binds"));
        hud_editor_bind = preferences.at("binds").at("hudEditor").get<std::vector<std::string>>();
        configured_turns = native::TurnSettings::from_settings(preferences);
        const bool timed_input = !opt.legacy_input && prefs.timed_input;
        input_timeline.set_timed(timed_input, input, held_codes);
        camera_controls.vertical_sensitivity = input.vertical_sensitivity;
        camera_controls.separate_vertical = input.separate_vertical;
        camera_controls.invert_y = input.invert_y;
        hud.preferences(preferences);
        hud.tas.bindings(input_timeline.binds());
        chat.line_seconds = preferences.at("hudChatSecs").get<double>();
        look_menu.refresh(preferences);
        audio.preferences(preferences);
        map_audio.preferences(preferences.at("mapVolume").get<float>(), preferences.at("muteMap").get<bool>());
        SDL_GL_SetSwapInterval(opt.frames ? 0 : prefs.vsync ? 1 : 0);
        audio.gain(preferences.at("muted").get<bool>() ? 0 : preferences.at("volume").get<float>());
        audio.set_sfx_pack(preferences.at("sfxPack").get<std::string>() == "custom");
        audio.set_music_pack(preferences.at("musicPack").get<std::string>() == "custom");
        video_music_catalog = audio.export_music_catalog(preferences.at("musicPack").get<std::string>() == "custom");
        const auto graphics_now = native::GraphicsSettings::read(preferences);
        sky_library.select(native::picked_sky(graphics_now.look, graphics_now.potato));
        if (renderer) {
            renderer->graphics_settings(preferences);
            renderer->set_player_glow(player_glow);
            renderer->set_glow_visible(
                    preferences.value("showPlayerGlow", true), preferences.value("firstPersonGlow", false)
            );
            renderer->set_hop_effects_visible(preferences.value("showHopFx", true));
            renderer->set_first_person_robe_visible(preferences.value("firstPersonRobe", true));
            renderer->set_fov(prefs.fov);
            renderer->set_viewmodel(
                    preferences.at("viewmodelFov").get<float>(),
                    preferences.at("viewmodelX").get<float>(),
                    preferences.at("viewmodelY").get<float>(),
                    preferences.at("viewmodelZ").get<float>(),
                    preferences.at("viewmodelLeftHand").get<bool>(),
                    prefs.viewmodel,
                    preferences.at("viewmodelBob").get<float>(),
                    preferences.at("viewmodelSway").get<float>()
            );
            renderer->set_inspect_style(preferences.at("viewmodelInspect") == "quiet");
            renderer->set_color_blind(preferences.value("colorBlind", std::string("off")));
            renderer->set_zones_visible(preferences.value("zonesVisible", true));
            renderer->set_effects_visible(preferences.value("effectsVisible", true));
            renderer->set_triggers_visible(preferences.value("triggersVisible", false));
            renderer->set_clips_visible(preferences.value("clipsVisible", false));
            renderer->set_water_quality(
                    preferences.value("waterQuality", std::string("simple")) == "refracted" ? 1 : 0
            );
        }
    };
    apply_preferences();
    native::MapDownload map_download;
    native::MapPreparation map_preparation;
    auto &loading = map_download.loading;
    auto &last_requested_map = map_download.requested;
    auto &load_progress = map_download.progress;
    std::string error;
    native::PracticeSegmented::remove_unsent(cache / "replays");
    native::ReplayLibrary replay_library(cache, identity);
    native::RunVault run_vault(cache / "run-vault");
    native::updates::Host updater(cache, default_root, identity, native::executable_path());
    recorder.diagnostics.set_client_version(identity.value("version", std::string("local")));
    recorder.diagnostics.set_device(gpu_renderer, SDL_GetPlatform());
    // Jump stats (!ssj). Display only — it reads the same pre-state, command and
    // events the simulation already produced and never feeds anything back.
    native::MovementFeedback feedback;
    native::TurnAdmission turn_admission;
    native::PracticeController practice;
    native::NumberedMenus numbered_menus{
            gun_menu, trigger_menu, race_picker, free_cameras.picker, practice.menu_open, look_menu
    };
    native::MenuCursor menu_cursor;
    native::LeaveHold leave_hold;
    std::string gauntlet_id, gauntlet_map;
    nlohmann::json gauntlet_progress;
    // The Daily Challenge's line while on the day's map (ui/daily-native.ts), drawn in the gauntlet line's place.
    std::string daily_line;
    if (!data_startup_notice.empty()) {
        hud.toasts.push(data_startup_notice, double(SDL_GetTicksNS()) / 1e9, 8);
        data_notice = data_startup_notice;
    }
    if (const auto update_notice = updater.startup_notice(); !update_notice.empty())
        hud.toasts.push(update_notice, double(SDL_GetTicksNS()) / 1e9, 8);
    constexpr unsigned display_notice_ms = 10000;
    if (const auto display_notice = display_guard.notice(); !display_notice.empty())
        hud.toasts.push(display_notice, double(SDL_GetTicksNS()) / 1e9, display_notice_ms / 1000.);
    // Smoke and benchmark runs never check for updates.
    const bool automatic_updates = !opt.frames && opt.menu_smoke.empty() && opt.runtime_smoke.empty();
    if (automatic_updates) updater.check_if_due();

    auto reset_feedback = [&](bool incomplete_history = false, bool keep_jump_stats = false, bool moved = false) {
        room_bridge.inputs.reset();
        if (moved) hud.jhud.moved(curr.tick);
        hud.reset_history(keep_jump_stats || moved, moved);
        ghost_compare.restart();
        const auto gain = feedback.ssj_gain;
        BhRunState timing{};
        BhSnapshot snapshot{};
        if (core) {
            bh_run_state(core.get(), &timing);
            bh_snapshot(core.get(), &snapshot);
        }
        if (moved)
            feedback.moved(timing.in_start != 0, snapshot.movement_mode == 1);
        else
            feedback.reset(timing.in_start != 0, snapshot.movement_mode == 1, incomplete_history);
        if (keep_jump_stats) feedback.ssj_gain = gain;
    };
    native::RunHeartbeat heartbeat;
    auto &zones = game.zones;
    std::vector<unsigned> bonus_tracks;
    nlohmann::json stage_zones = nlohmann::json::array();
    auto &progress_mutex = map_download.mutex;
    auto &download = map_download.jobs;
    native::MapJobs<bool> prefetch;
    auto &map_preparing = map_download.preparing;
    std::string prefetch_map, prefetch_sha, prefetch_active, prefetch_done;
    auto cancel_prefetch = [&]() {
        prefetch.cancel();
        prefetch_map.clear();
        prefetch_sha.clear();
        prefetch_active.clear();
    };
    native::InputScheduler input_scheduler;
    input_scheduler.reset(SDL_GetTicksNS());
    using Clock = std::chrono::steady_clock;
    native::ActivityCounter activity;
    constexpr double run_second_ns = 1'000'000'000;
    native::RunHistory run_history;
    run_history.load(cache / "run-history.json");
    native::SplitBook split_book;
    split_book.load(cache / "run-splits.json");
    activity.input(std::chrono::duration<double>(Clock::now().time_since_epoch()).count());
    auto activity_time = Clock::now();
    native::InputClock input_clock;
    // A focus, menu or restart reset: the simulation starts again from now and
    // motion from before it is dropped rather than handed to the next tick.
    auto reset_input_timing = [&]() {
        input_scheduler.reset(SDL_GetTicksNS());
        input_timeline.restart(input, held_codes);
        camera_controls.clear();
        SDL_FlushEvent(SDL_EVENT_MOUSE_MOTION);
        input_backend.barrier();
        input_clock.reset();
        leave_hold.cancel();
        restart_guard.cancel();
    };
    auto capture = [&](bool on) {
        const bool was_captured = captured;
        input_backend.capture(false);
        if (chat.active) {
            chat.close();
            SDL_StopTextInput(window.get());
        }
        input_timeline.release(input, held_codes);
        reset_input_timing();
        // Raw keys off before relative mode changes: SDL 3.4 restarts its raw-input thread on each toggle, and with raw
        // keys on, key-ups in that gap are lost. With them off, the message loop delivers them.
        if (!on) {
            native::set_raw_keyboard(false);
        }
        if (!SDL_SetWindowRelativeMouseMode(window.get(), on)) {
            captured = false;
            std::cerr << "Relative mouse mode failed: " << SDL_GetError() << '\n';
            ++frame_diagnostics.relative_mode_failures;
        } else
            captured = on;
        frame_log.changed.capture |= captured != was_captured;
        native::set_raw_keyboard(captured);
        input_clock.reset();
    };
    // from_focus_loss: the window mode change waits until focus returns.
    auto show_menu = [&](bool on, bool from_focus_loss = false) {
        frame_log.changed.pause |= menu && menu->visible() != on;
        if (on) hud_editor.close();
        if (on) menu_state.reset();
        if (on) {
            input_timeline.keyboard_focus_lost();
            console_holds.clear();
            active_command_binds.clear();
            console_binds.release_all();
            input_timeline.set_command_held(0);
        }
        if (on) {
            viewer.controls.dragging = false;
            viewer.orbit_drag = false;
        }
        SDL_SetWindowAlwaysOnTop(window.get(), !on && prefs.always_on_top);
        // Hidden before the window goes exclusive, shown once it is composited.
        if (menu && !on) menu->set_visible(false);
        if (menu) window_modes.set_menu(on, from_focus_loss, preferences);
        if (menu && on) menu->set_visible(true);
        // Each pause re-announces the paused map (a fresh still for a
        // separate GTK window); sent with the menu state once it is visible.
        if (on && core && menu) gameplay_backdrop_due = true;
        if (on) audio.pause();
        resume_wanted = !on && bool(core);
        if (resume_wanted) SDL_RaiseWindow(window.get());
        capture(resume_wanted && focused && !(viewer.active && viewer.controls.visible));
        input_scheduler.reset(SDL_GetTicksNS());
        prev = curr;
    };
    uint64_t chat_request = 0;
    auto chat_suggest = [&]() {
        ++chat_request;
        if (menu && menu_ready)
            menu->evaluate_js(
                    "window.bunnyhopNativeMenu?.onChatSuggest?.("
                    + nlohmann::json({{"text", chat.input}, {"request", chat_request}}).dump() + ")"
            );
    };
    auto open_chat = [&](bool command) {
        if (!core || viewer.active || !captured || !menu || !menu_ready) return;
        input_timeline.release(input, held_codes);
        camera_controls.clear();
        leave_hold.cancel();
        restart_guard.cancel();
        // Keep gameplay running with neutral input while exposing the pointer for chat links.
        chat.open(command);
        native::set_raw_keyboard(false);
        SDL_SetWindowRelativeMouseMode(window.get(), false);
        SDL_StartTextInput(window.get());
        int w = 0, h = 0;
        SDL_GetWindowSize(window.get(), &w, &h);
        SDL_Rect area{16, std::max(0, h - 120), std::max(1, w - 32), 32};
        SDL_SetTextInputArea(window.get(), &area, 0);
        chat_suggest();
    };
    bool chat_drag = false;
    auto close_chat = [&]() {
        chat_drag = false;
        chat.close();
        SDL_StopTextInput(window.get());
        if (captured && focused && (!menu || !menu->visible()) && !menu_cursor.held()) {
            SDL_SetWindowRelativeMouseMode(window.get(), true);
            native::set_raw_keyboard(true);
        }
        input_timeline.release(input, held_codes);
        camera_controls.clear();
    };
    auto room_control = [&](const nlohmann::json &command) {
        if (menu && menu_ready) menu->evaluate_js("window.bunnyhopNativeMenu?.onRoomControl?.(" + command.dump() + ")");
    };
    auto run_event = [&](nlohmann::json event) {
        if (!native::practice_allows_event(practice.active, event.value("type", std::string()))
            || !turn_admission.allows_event(event.value("type", std::string())))
            return;
        if (!menu || opt.frames || !opt.menu_smoke.empty()) return;
        event["generation"] = heartbeat.generation;
        event["map"] = map_id;
        event["style"] = active_style;
        event["build"] = identity.value("build", std::string("bunnyhop-native/local"));
        event["wasm"] = identity.value("wasm", std::string());
        if (menu_ready)
            menu->evaluate_js("window.bunnyhopNativeMenu?.onRunEvent?.(" + event.dump() + ")");
        else
            menu_handover.hold(std::move(event));
    };
    auto tutorial_practice = [&]() {
        return tutorial_runner.practice(map_id);
    };
    // The signed-in account's display name for replay headers (menu "playerName"), "player" until it says.
    std::string replay_player = "player";
    auto begin_record = [&]() {
        tas.clock.restart();
        if (turn_admission.local_only) score_notice.clear();
        turn_admission.reset();
        recorder.input.stop();
        recorder.clear(false);
        const auto event = heartbeat.invalidate();
        heartbeat.restart();
        run_event(event);
        // Practice mode records too: its teleports can follow checkpoint paths to the Segmented board.
        const bool practice_blocks = practice.active && !native::practice_records(practice, active_style);
        if (practice_blocks || viewer.active || room.spectator_target || tutorial_practice() || zones.empty()
            || opt.frames || !opt.menu_smoke.empty())
            return;
        recorder.begin(
                core.get(),
                cache,
                map_id,
                identity.at("build").get<std::string>(),
                active_style,
                replay_player,
                configured_turns,
                held_knife.loadout(),
                charm_loadout
        );
        run_history.select(map_id, active_track, active_style, double(SDL_GetTicksNS()) / run_second_ns);
    };
    // A track-style switch's restart point for the next reset (track_style_switch.hpp).
    std::optional<native::StartPoint> restart_at;
    bool canonical_race_start = false;
    auto reset = [&]() {
        const bool canonical = std::exchange(canonical_race_start, false);
        const auto at = std::exchange(restart_at, std::nullopt);
        stop_camera_preparation();
        viewer.controls = {};
        viewer.controls.pending.reset();
        viewer.orbit_drag = false;
        // R / B / M, a style switch, a map or watching someone: back in your eyes, keys released.
        free_cameras.stop(free_look_input);
        if (!core) return;
        if (pending_action != "play") cancel_prefetch();
        gun_menu.close();
        trigger_menu.close();
        eye_camera.reset();
        stair_camera.reset();
        // Restarting with time on the clock has its own sound; from the start zone it is silent.
        BhRunState before{};
        const bool had_time =
                !viewer.active && !room.spectator_target && bh_run_state(core.get(), &before) && before.status != 0;
        bh_record_end(core.get());
        room_events |= 8;
        practice.restart();
        if (third_person && !room.spectator_target) {
            practice.active = true;
            if (practice.tool.empty()) practice.tool = "camera";
        }
        if (viewer.active) {
            require(bh_replay_stop(core.get()), core.get(), "Stopping replay");
            viewer.active = false;
            viewer.id.clear();
        }
        game.configure_timer();
        active_style = active_track ? "autohop" : selected_style;
        if (tutorial_runner.lesson && tutorial_runner.lesson->is_active() && active_style != "legit"
            && active_style != "scroll")
            active_style = "autohop";
        apply_sensitivity();
        hud.context(replay_list, map_id, active_style, active_track);
        room.solo_display(map_id, replay_player, active_style);
        game.restart(active_style);
        const auto restart =
                at ? native::RestartPlacement::at(core.get(), map_id, active_track, *at)
                   : native::RestartPlacement::place(
                             core.get(),
                             map_id,
                             active_track,
                             zones,
                             tutorial_runner.lesson && tutorial_runner.lesson->is_active() ? nullptr : &start_points,
                             canonical
                     );
        curr = restart.state;
        const bool in_lesson = tutorial_runner.lesson && tutorial_runner.lesson->is_active();
        if (in_lesson) tutorial_runner.restart(core.get(), active_style, curr);
        hud.set_lesson(in_lesson && tutorial_runner.lesson->lesson_id() != "final");
        // The knife pool moves on before the attempt starts, so the whole run holds one knife.
        if (held_knife.advance(next_knife_event) && menu && menu_ready) menu->evaluate_js(held_knife.menu_script());
        next_knife_event = native::KnifePoolEvent::restart;
        if (renderer) {
            renderer->reset_presentation();
            scope.reset();
            renderer->set_viewmodel_weapon(std::nullopt);
            renderer->set_cosmetics(outfit, held_knife.loadout(), charm_loadout);
        }
        audio.reset();
        if (had_time) audio.restarted();
        hud.reset_history(true);
        viewer.camera.reset();
        prev = curr;
        reset_input_timing();
        input.set_angles(restart.pitch.value_or(curr.teleport_angles[0]), curr.teleport_angles[1]);
        if (restart.practice && !practice.active) {
            practice.active = true;
            practice.tool = "spawn";
        }
        practice.spawn_used = restart.practice;
        kept_weapons.restarted(practice.active || zones.empty(), settings.physics >= 10);
        begin_record();
        reset_feedback(false, true);
        reset_input_timing();
        // A visit's kept checkpoints, and a style or track not seen yet this visit: theirs come back now.
        kept_checkpoints.come_back(
                practice,
                core.get(),
                map_id,
                selected_style,
                active_track,
                prefs.practice_keep_checkpoints
                        && native::practice_unavailable(
                                   true, false, map_id == native::TutorialRunner::map_id, !gauntlet_id.empty()
                        )
                                   .empty(),
                json_writer
        );
        // (toast() is declared after reset; set its state directly.)
        if (const auto line = kept_checkpoints.take_line())
            hud.toasts.push(std::string(*line), double(SDL_GetTicksNS()) / 1e9, 5);
        // Every attempt from a spawn that can't count says so for its whole length.
        if (restart.practice)
            score_notice = native::practice_spawn_notice;
        else if (score_notice == native::practice_spawn_notice)
            score_notice.clear();
    };
    auto practice_reason = [&]() {
        return native::practice_unavailable(
                bool(core), viewer.active, map_id == native::TutorialRunner::map_id, !gauntlet_id.empty()
        );
    };
    auto toast = [&](const std::string &text, unsigned ms = 3000) {
        hud.toasts.push(text, double(SDL_GetTicksNS()) / 1e9, double(ms) / 1000);
    };
    native::PendingMenuScript menu_script;
    auto practice_use = [&](const std::string &tool) {
        if (const auto notice = practice.activate(core.get(), tool)) toast(*notice, 5000);
        run_event(practice.enter(core.get(), tool, recorder, heartbeat, score_notice));
    };
    auto practice_action = [&](const std::string &action,
                               bool bound = false,
                               std::optional<bool> value = std::nullopt,
                               const std::optional<native::StageTarget> &stage = std::nullopt) {
        const auto unavailable = practice_reason();
        if (!unavailable.empty()) {
            toast(unavailable);
            return;
        }
        if (free_cameras.freecam.active() && native::freecam_blocks_practice(action)) {
            const auto &codes = input_timeline.binds().codes("freecam");
            toast(native::Freecam::practice_refusal(codes.empty() ? std::string_view() : codes.front()));
            return;
        }
        BhRunState timing{};
        bh_run_state(core.get(), &timing);
        practice.segment_status(bh_segment_loads(core.get()), active_style == "tas");
        const bool flight_allowed = native::InfiniteFlight::allowed(core.get());
        if (bound && action != "toggle" && !practice.key_allowed(action, timing.status == 1, flight_allowed)) {
            if (practice.hinted_run != timing.start_tick) {
                practice.hinted_run = timing.start_tick;
                toast("Type !cp to use checkpoints and noclip during a run.", 3500);
            }
            return;
        }
        const bool checkpoint_tool =
                action != "toggle" && action != "on" && action != "off" && action != "keepVelocity";
        if (checkpoint_tool)
            if (const auto line = kept_checkpoints.take_line()) toast(std::string(*line), 5000);
        if (action == "menu") {
            practice.menu_open = !practice.menu_open;
            numbered_menus.opened(native::NumberedMenus::Menu::checkpoints);
            return;
        }
        if (action == "keepVelocity") {
            if (practice.segmented) return;
            preferences["practiceKeepVelocity"] = value.value_or(!prefs.practice_keep_velocity);
            prefs = native::Preferences::from_settings(preferences);
            menu_state.settings_changed();
            json_writer.write(cache / "settings.json", preferences);
            return;
        }
        if (action == "toggle" || action == "on" || action == "off") {
            const auto requested = action == "toggle" ? std::optional<bool>{} : action == "on";
            const auto change =
                    native::PracticeMode::apply(practice, start_points, map_id, requested, practice_use, reset);
            using Change = native::PracticeMode::Change;
            if (change == Change::on) toast(native::PracticeController::help(input_timeline.binds()), 6000);
            if (change == Change::cleared_spawns) {
                json_writer.write(cache / "start-points.json", start_points.points);
                toast("Practice mode off. Practice spawns cleared. You're back at the start.");
            } else if (change == Change::off) {
                toast("Practice mode off. You're back at the start.");
            }
            return;
        }
        // Delete / Clear all (web 0.0.44, !delcp / !clearcps): only the checkpoints go, never the run.
        if (action == "delete" || action == "clear") {
            const auto number = practice.number();
            // Clear all deletes the kept copies too, even with none left in the list.
            if (action == "clear") kept_checkpoints.clear(map_id, selected_style, active_track);
            const auto deleted =
                    action == "delete" ? size_t(practice.remove(core.get())) : practice.clear_checkpoints(core.get());
            if (action == "delete" && deleted && prefs.practice_keep_checkpoints)
                kept_checkpoints.persist(practice, map_id);
            kept_checkpoints.flush(json_writer);
            if (!deleted)
                toast("No checkpoint yet. Press C to save one.");
            else if (action == "clear")
                hud.echo(
                        deleted == 1 ? "Checkpoint deleted" : "All " + std::to_string(deleted) + " checkpoints deleted"
                );
            else
                hud.echo(
                        "Checkpoint " + std::to_string(number) + " deleted"
                        + (practice.checkpoints.empty() ? std::string()
                                                        : ", " + std::to_string(practice.checkpoints.size()) + " left")
                );
            return;
        }
        if (action == "save") {
            // This style + track's kept list first, so the new one goes after it and nothing kept is lost.
            kept_checkpoints.come_back(
                    practice,
                    core.get(),
                    map_id,
                    selected_style,
                    active_track,
                    prefs.practice_keep_checkpoints,
                    json_writer
            );
            // A checkpoint saved where no run may submit taints a recording that later follows its path.
            const bool tainted = practice.spawn_used || practice.camera_used || practice.gun_used || practice.slowed
                                 || turn_admission.local_only || native::style_speed(active_style) != 1;
            practice.save(core.get(), input, selected_style, active_style, active_track, tainted);
            if (prefs.practice_keep_checkpoints) kept_checkpoints.persist(practice, map_id);
            kept_checkpoints.flush(json_writer);
            hud.echo("Checkpoint " + std::to_string(practice.number()) + " saved");
            return;
        }
        if (action == "stage") {
            if (!stage) return;
            // !s <n> (web stages.ts): practice from a stage's start, standing still, the view kept.
            practice_use("teleport");
            const bool placed = practice.teleport_to(
                    core.get(), stage->position, float(input.yaw()), float(input.pitch), curr, prev
            );
            stair_camera.reset();
            if (placed)
                toast(stage->line, 3500);
            else
                toast("You're stuck in a wall. Noclip out, or try another stage.", 4000);
            return;
        }
        if (action == "noclip") {
            // Infinite flies in the core: the recording carries on and the attempt stays a real one.
            if (!practice.noclip && practice.infinite_flight.toggle(core.get())) return;
            if (!practice.noclip) {
                BhRunState before{};
                bh_run_state(core.get(), &before);
                practice_use("noclip");
                if (before.status == 1) toast("Noclip: timer stopped. Press R for a real run.", 3500);
                practice.noclip = true;
                practice.begin_flight(curr);
            } else {
                const auto result = practice.exit_flight(core.get(), input, curr, prev);
                if (!result) toast("You're stuck in a wall. Noclip again, or teleport to a checkpoint.", 4000);
            }
        } else if (action == "tele" || action == "prev" || action == "next") {
            if (practice.checkpoints.empty()) {
                toast("No checkpoint yet. Press C to save one.");
                return;
            }
            if (action != "tele") {
                practice.step(action == "prev" ? -1 : 1);
                if (prefs.practice_keep_checkpoints) kept_checkpoints.persist(practice, map_id);
                kept_checkpoints.flush(json_writer);
            }
            const auto &cp = practice.checkpoints[practice.current];
            if (cp.selected != selected_style) {
                toast("That checkpoint was saved in another style.");
                return;
            }
            if (cp.kept()) {
                if (const auto notice = practice.activate(core.get(), "teleport")) toast(*notice, 5000);
                run_event(practice.enter(core.get(), "kept", recorder, heartbeat, score_notice));
                const bool placed =
                        practice.teleport_kept(core.get(), active_style, prefs.practice_keep_velocity, curr, prev);
                active_style = cp.style;
                apply_sensitivity();
                active_track = cp.track;
                stair_camera.reset();
                input.set_angles(float(cp.pitch), float(cp.yaw), native::yaw_set_spawn);
                if (!placed)
                    toast("You're stuck in a wall. Noclip, or teleport to another checkpoint.", 4000);
                else
                    hud.echo(
                            "Checkpoint " + std::to_string(practice.number()) + " of "
                            + std::to_string(practice.checkpoints.size())
                    );
            } else {
                // A Normal teleport keeping the checkpoint's speed follows its path (practice_segmented.hpp).
                const bool may_follow = native::teleport_may_follow(
                        {practice.segmented, room.spectator_target.has_value(), recorder.replay_map, map_id},
                        cp,
                        prefs.practice_keep_velocity
                );
                const auto restored = practice.restore(core.get(), may_follow);
                if (cp.style == "tas")
                    tas.clock.loaded();
                else
                    tas.clock.restart();
                if (restored.followed) {
                    if (const auto notice = practice.activate(core.get(), "teleport")) toast(*notice, 5000);
                }
                if (practice.segmented || restored.followed) {
                    recorder.resume_segment(core.get());
                    // A Segmented run is measured from its last load: its finish still reports an FPS.
                    frame_log.start_run();
                    recorder.diagnostics.start(SDL_GetTicksNS(), input_timeline.queue(), input_timeline.timed());
                    run_event(heartbeat.invalidate());
                    if (practice.segmented)
                        practice.segment_status(bh_segment_loads(core.get()), active_style == "tas");
                } else {
                    practice_use("teleport");
                }
                const bool load = practice.segmented || restored.followed;
                practice.noclip = false;
                active_style = cp.style;
                apply_sensitivity();
                active_track = cp.track;
                curr = practice.restore_velocity(core.get(), prefs.practice_keep_velocity || load);
                prev = curr;
                stair_camera.reset();
                // The replay explains a load by its loads trailer; a practice teleport is a spawn set.
                input.set_angles(
                        restored.view.pitch, restored.view.yaw, load ? native::yaw_set_teleport : native::yaw_set_spawn
                );
                hud.echo(
                        "Checkpoint " + std::to_string(practice.number()) + " of "
                        + std::to_string(practice.checkpoints.size())
                );
            }
        } else
            throw std::runtime_error("Unknown practice action");
        if (renderer) renderer->reset_presentation();
        scope.reset();
        audio.reset();
        reset_feedback(false, false, true);
        reset_input_timing();
        room_events |= 8;
    };
    auto leave_map = [&]() {
        stop_camera_preparation();
        viewer.controls = {};
        viewer.controls.pending.reset();
        viewer.orbit_drag = false;
        show_menu(true);
        if (menu && menu_ready) menu->evaluate_js("window.bunnyhopNativeMenu?.onLeaveMap?.()");
        map_download.cancel();
        map_download.note_left_map();
        map_preparation.cancel();
        cancel_prefetch();
        pending_replay.clear();
        pending_action.clear();
        pending_tutorial.clear();
        tutorial_runner.stopped = true;
        replay_compare.clear();
        replay_compare_import.reset();
        copy_starts.reset();
        if (renderer) paint_store.flush(renderer->paint_marks(), json_writer);
        game.leave(practice);
        kept_checkpoints.new_visit();
        tutorial_runner.lesson.reset();
        viewer.active = false;
        viewer.paused = false;
        viewer.id.clear();
        viewer.session.info = nullptr;
        ghosts.handle = 0;
        ghosts.enabled = false;
        ghosts.id.clear();
        ghosts.info = nullptr;
        race_ghost_imports.reset();
        ghosts.slots = {};
        gauntlet_id.clear();
        gauntlet_map.clear();
        gauntlet_progress = nullptr;
        zones.clear();
        bonus_tracks.clear();
        map_id.clear();
        audio.set_map(nullptr);
        map_audio.stop();
        active_track = 0;
        active_style = selected_style;
        curr = {};
        prev = {};
        recorder.clear(true);
        score_notice.clear();
        hud.toasts.clear();
        error.clear();
        turn_admission.reset();
        run_event(heartbeat.invalidate());
        reset_feedback();
        reset_input_timing();
        audio.reset();
        if (backdrop) backdrop->release();
        backdrop_shown.clear();
        backdrop_failed.clear();
        backdrop_source.clear();
        backdrop_cut = false;
        gameplay_backdrop_due = false;
        menu_state.reset();
        room.close();
        room_modes.close(room.generation);
        numbered_menus.close_all();
        free_cameras.stop(free_look_input);
        observed_spectator.reset();
    };
    auto apply_room_mode = [&](const native::RoomModeAction &action) {
        if (action.stop_spectating) {
            room.spectator_target.reset();
            if (menu && menu_ready)
                menu->evaluate_js("window.bunnyhopNativeMenu?.onRoomCommand?.({t:'spec',target:null})");
        }
        if (action.restart && core) {
            if (tutorial_runner.lesson) tutorial_runner.lesson->stop();
            tutorial_runner.demo = false;
            // A race's style is for the race only: it doesn't replace the style you picked for the next launch.
            if (!action.style.empty()) selected_style = action.style;
            active_track = action.track;
            if (action.canonical_start) {
                restart_at.reset();
                practice.clear(core.get());
                // The website keeps checkpoints through a race start: the kept copies come back, quietly.
                kept_checkpoints.new_visit(false);
                third_person = false;
                canonical_race_start = true;
            }
            reset();
            show_menu(false);
        }
        if (action.room_race_go) audio.play("countdown_go");
        if (action.room_race_finish) audio.play("finish_pb");
    };
    auto load_map = [&](const std::string &path,
                        const std::string &content,
                        const std::string &id,
                        const nlohmann::json &detail) {
        copy_starts.reset();
        frame_log.changed.map_load = true;
        game.prepare_workers(path, content, detail);
        auto next = map_preparation.take(path, content, settings, detail);
        const auto &next_zones = next.zones;
        std::unique_ptr<native::Tutorial> next_tutorial;
        if (id == native::TutorialRunner::map_id)
            next_tutorial = tutorial_runner.prepare(data_location::from_utf8(path), assets, selected_style);
        audio.set_classic_loader([content, cache]() {
            if (!content.empty()) native::download_classic_sounds(data_location::from_utf8(content), cache);
        });
        auto next_renderer = map_preparation.renderer ? std::move(map_preparation.renderer)
                                                      : std::make_unique<native::Renderer>(gl, next.core.get(), assets);
        next_renderer->set_map_identity(id, detail.is_object() ? detail.value("sha256", std::string()) : std::string());
        split_book.set_map(id, detail.is_object() ? detail.value("sha256", std::string()) : std::string());
        next_renderer->load_map_volumes(data_location::from_utf8(path));
        if (renderer) paint_store.flush(renderer->paint_marks(), json_writer);
        game.install(std::move(next.core), std::move(next_renderer), practice, audio);
        kept_checkpoints.new_visit();
        // Smoke and frame-count runs neither read nor write saved paint (no BSP hash, nothing saved).
        const bool keeps_paint = !opt.frames && opt.runtime_smoke.empty() && detail.is_object();
        paint_store.load(id, keeps_paint ? detail.value("sha256", std::string()) : "", renderer->paint_marks());
        map_audio.start(core.get(), data_location::from_utf8(path), data_location::from_utf8(content));
        stair_camera.load(core.get());
        viewer.stairs.load(core.get());
        // The pause screen shows this map itself, never the home tour.
        if (backdrop) backdrop->release();
        backdrop_shown.clear();
        backdrop_failed.clear();
        backdrop_cut = false;
        gameplay_backdrop_due = true;
        if (pending_action != "play" && opt.replay.empty() && !opt.frames && opt.runtime_smoke.empty())
            activity.loaded(id);
        kept_weapons.forget();
        race_ghost_imports.reset();
        ghosts.slots = {};
        zones = next_zones;
        stage_zones = native::stage_zones_json(zones);
        bonus_tracks.clear();
        for (const auto &zone : zones) {
            if (zone.kind == 0 && zone.track
                && std::find(bonus_tracks.begin(), bonus_tracks.end(), zone.track) == bonus_tracks.end())
                bonus_tracks.push_back(zone.track);
        }
        renderer->set_zones(zones);
        viewer.camera.reset();
        hud.reset_history();
        tutorial_runner.lesson = std::move(next_tutorial);
        tutorial_runner.demo = false;
        map_id = id;
        error.clear();
        viewer.active = false;
        ghosts.handle = 0;
        ghosts.enabled = false;
        ghosts.id.clear();
        // A new map brings the knife pool's next knife, except for a map loaded to watch a replay.
        next_knife_event = pending_replay.empty() ? native::KnifePoolEvent::map : native::KnifePoolEvent::none;
        reset();
        apply_preferences();
        renderer->set_cosmetics(outfit, held_knife.loadout(), charm_loadout);
        renderer->set_ghost_cosmetics(ghost_cosmetic, trail_cosmetic, shape_cosmetic);
        renderer->prewarm_hop_layer();
        apply_room_mode(room_modes.map_loaded(map_id, room.spectator_target.has_value(), epoch_ms()));
        native::release_unused_memory();
    };
    auto request_map = [&](const std::string &id) {
        copy_starts.reset();
        if (!opt.runtime_smoke.empty()) throw std::runtime_error("Offline runtime smoke attempted a map download");
        if (map_download.loading_map(id)) {
            map_download.note_refused(id, "it is already loading");
            return;
        }
        if (!native::valid_map_id(id)) throw std::runtime_error("Invalid map name");
        cancel_prefetch();
        error.clear();
        show_menu(true);
        if (core) bh_record_end(core.get());
        run_event(heartbeat.invalidate());
        // A background still downloading gives way; one already on screen
        // stays until this map has loaded.
        if (backdrop) backdrop->cancel_loading();
        map_preparation.cancel();
        frame_log.changed.map_load = true;
        map_download.start(id, cache, lock_cache);
    };
    // The scoreboard and vote are display only: a bad field there is logged and never stops a room event (a throw here
    // used to repeat in chat on every snapshot and drop the map change that came with it).
    std::string room_display_error;
    auto refresh_room_display = [&](double now) {
        try {
            room.refresh_display(now);
            room.refresh_spectators(hud.extras);
            room_display_error.clear();
        } catch (const std::exception &e) {
            if (room_display_error != e.what()) std::cerr << "Room display: " << e.what() << '\n';
            room_display_error = e.what();
        }
    };
    auto apply_room_event = [&](const nlohmann::json &message) {
        const auto lifecycle = room.generation;
        const bool vote_was_shown = room.vote_display.count != 0;
        const auto next = room.event(message);
        refresh_room_display(std::chrono::duration<double>(Clock::now().time_since_epoch()).count());
        // One menu at a time: a vote coming up closes the guns menu, which would take its digits.
        if (!vote_was_shown && room.vote_display.count != 0) gun_menu.close();
        room_bridge.voice().room(room);
        if (!room.id.empty()) {
            // Joining a room ends solo practice. Practice started in the room carries on through its events.
            const bool joined = room.generation != lifecycle;
            const bool tainted = joined && (practice.active || practice.noclip);
            if (joined) {
                practice.clear(core.get());
                kept_checkpoints.new_visit();
            }
            gauntlet_id.clear();
            gauntlet_map.clear();
            gauntlet_progress = nullptr;
            if (tainted && core) reset();
            if (joined && core) {
                kept_checkpoints.come_back(
                        practice,
                        core.get(),
                        map_id,
                        selected_style,
                        active_track,
                        prefs.practice_keep_checkpoints && practice_reason().empty(),
                        json_writer
                );
                if (const auto line = kept_checkpoints.take_line()) toast(std::string(*line), 5000);
            }
        }
        apply_room_mode(room_modes.event(message, map_id, room.spectator_target.has_value(), epoch_ms()));
        if (!next.empty() && native::valid_map_id(next) && (next != map_id || download.valid())) {
            pending_replay.clear();
            pending_action.clear();
            pending_tutorial.clear();
            pending_tutorial_demo = false;
            active_track = 0;
            request_map(next);
        }
    };
    native::ReplayMetadata replay_metadata;
    // Only clean finishes archived by this host enter its local PB registry.
    // Old/unclassified and deliberately local-only archives remain replayable,
    // but must not silently become a personal best or an attract PB.
    nlohmann::json backdrop_pbs = nlohmann::json::object();
    try {
        if (std::filesystem::exists(cache / "backdrop-pbs.json")
            && std::filesystem::file_size(cache / "backdrop-pbs.json") < 128 * 1024) {
            const auto saved = nlohmann::json::parse(native::read_text(cache / "backdrop-pbs.json"));
            if (saved.is_object()) backdrop_pbs = saved;
        }
    } catch (const std::exception &e) {
        std::cerr << "Backdrop PBs: " << e.what() << '\n';
    }
    auto valid_backdrop_replay = [&](const std::filesystem::path &path, const std::string &map) {
        if (!std::filesystem::is_regular_file(path) || std::filesystem::is_symlink(path)
            || std::filesystem::file_size(path) > 8 * 1024 * 1024)
            throw std::runtime_error("Invalid backdrop replay file");
        const auto info = replay_metadata.read(path);
        if (info.at("map") != map || info.value("style", std::string("autohop")) != "autohop"
            || info.value("track", 0) != 0
            || info.at("endTick").get<uint32_t>() <= info.at("startTick").get<uint32_t>())
            throw std::runtime_error("Backdrop replay is not a completed Normal main-track run of this map");
        return info;
    };
    auto local_backdrop_replay = [&](const std::string &map) -> std::string {
        try {
            if (backdrop_pbs.contains(map)) {
                const auto path =
                        native::replay_file(cache / "replays", backdrop_pbs.at(map).at("id").get<std::string>());
                valid_backdrop_replay(path, map);
                return native::data_location::utf8(path);
            }
        } catch (const std::exception &e) {
            std::cerr << "Local backdrop PB: " << e.what() << '\n';
        }
        return {};
    };
    auto refresh_replays = [&]() {
        replay_library.refresh();
    };
    auto open_replay = [&](const std::filesystem::path &path,
                           const std::string &action,
                           unsigned ghost_slot = 0,
                           bool full_recording = false) {
        if (ghost_slot >= ghosts.slots.size()) throw std::runtime_error("Invalid ghost slot");
        if (action != "ghost") {
            replay_compare.clear();
            replay_compare_import.reset();
        }
        if (!core) throw std::runtime_error("Load the replay map first");
        recorder.input.stop();
        // Watching a replay keeps your checkpoints for when you play again (Throw 11-26); the rest of practice resets.
        practice.clear_keeping_checkpoints();
        if (tutorial_runner.lesson) tutorial_runner.lesson->stop();
        tutorial_runner.demo = false;
        renderer->reset_presentation();
        scope.reset();
        bh_record_end(core.get());
        run_event(heartbeat.invalidate(native::RunHeartbeat::Reset::start));
        audio.reset();
        if (action == "ghost") {
            const auto info = replay_metadata.read(path);
            active_track = info.value("track", 0u);
            selected_style = info.value("style", std::string("autohop"));
            const auto source = ghosts.requested_sources[ghost_slot];
            const nlohmann::json request = {
                    {"ghostSlot", ghost_slot},
                    {"source",
                     source == native_render::GhostSource::pb   ? "pb"
                     : source == native_render::GhostSource::wr ? "wr"
                                                                : "custom"},
                    {"track", active_track},
                    {"style", selected_style},
                    {"replace", true},
                    {"id", data_location::utf8(path.filename())}
            };
            race_ghost_imports.request(
                    request, game.map_path, game.content_root, path.parent_path(), native::decode_base64
            );
            reset();
            show_menu(false);
        } else {
            try {
                viewer.session = native::ReplaySession::open(
                        core.get(), path, full_recording, native::ReplaySession::Seek::later, true
                );
                bh_replay_keyframes(core.get(), 1);
                if (viewer.session.info.value("differentBuild", false))
                    toast("Recorded on a different build of this map, so playback may desync.", 5000);
            } catch (const std::exception &error) {
                reset();
                throw std::runtime_error(std::string("Loading native replay: ") + error.what());
            }
            const auto runner_loadout = viewer.session.info.value("packedLoadout", nlohmann::json()).is_string()
                                                ? viewer.session.info.at("packedLoadout").get<std::string>()
                                                : std::string();
            viewer.runner_outfit = native_render::packed_outfit(runner_loadout).value_or(outfit);
            viewer.runner_loadout = runner_loadout;
            const auto runner_charm = viewer.session.info.value("packedLoadoutExt", nlohmann::json());
            viewer.runner_charm = runner_charm.is_string() ? runner_charm.get<std::string>() : std::string();
            renderer->set_cosmetics(viewer.runner_outfit, runner_loadout, viewer.runner_charm);
            viewer.begin(path);
            viewer.seek_to_start();
            replay_timeline.request(path, viewer.id);
            recorder.clear(true);
            curr = prev = viewer.session.initial.snapshot.player;
            input.set_angles(viewer.session.initial.view.pitch, viewer.session.initial.view.yaw);
            reset_feedback();
            reset_input_timing();
            show_menu(false);
        }
    };
    auto refresh_playback_pose = [&]() {
        if (core && viewer.active) {
            bh_state(core.get(), &curr);
            prev = curr;
            BhCmd cmd{};
            bh_last_command(core.get(), &cmd);
            input.set_angles(cmd.pitch, cmd.yaw);
            renderer->reset_presentation();
            hud.reset_history();
            audio.reset();
            reset_input_timing();
        }
    };
    auto seek_playback = [&](uint32_t tick) {
        if (!core || !viewer.active) return;
        native::ReplayPose pose;
        std::vector<native::PrerollFrame> preroll;
        try {
            preroll = native::gather_replay_preroll(
                    core.get(),
                    viewer.session.range.clamp(tick),
                    viewer.session.range.tick_interval,
                    viewer.stairs_shown() ? &viewer.stairs : nullptr
            );
            pose = viewer.session.seek(core.get(), tick);
        } catch (const std::exception &failure) {
            reset();
            show_menu(true);
            throw std::runtime_error(std::string("Replay seek stopped: ") + failure.what());
        }
        curr = prev = pose.snapshot.player;
        input.set_angles(pose.view.pitch, pose.view.yaw);
        renderer->reset_presentation();
        scope.reset();
        audio.reset();
        hud.reset_history();
        if (viewer.camera.mode != "free") viewer.camera.reset();
        viewer.camera.preroll(core.get(), preroll, viewer.session.range.tick_interval);
        viewer.preroll = std::move(preroll);
        camera_controls.clear();
        reset_feedback(curr.tick != 0);
        reset_input_timing();
    };
    auto replay_action = [&](native::ReplayControls::Action action) {
        viewer.action(action, curr.tick, camera_controls);
    };
    video.bind({game, viewer, curr, preferences, outfit, assets, cache, opt}, refresh_playback_pose);
    menu_smoke.bind(
            {window.get(),
             game,
             curr,
             menu,
             backdrop,
             backdrop_source,
             backdrop_shown,
             backdrop_png,
             still_encoder,
             gameplay_backdrop_due,
             menu_ready,
             download,
             error,
             running}
    );
    auto request_replay = [&](const std::filesystem::path &path,
                              const std::string &action,
                              unsigned ghost_slot = 0,
                              bool full_recording = false) {
        if (ghost_slot >= ghosts.slots.size()) throw std::runtime_error("Invalid ghost slot");
        const auto info = replay_metadata.read(path);
        const auto id = info.at("map").get<std::string>();
        if (!native::valid_map_id(id)) throw std::runtime_error("Replay has invalid map name");
        if (map_id != id || !core) {
            pending_replay = native::data_location::utf8(path);
            pending_action = action;
            pending_ghost_slot = ghost_slot;
            ghosts.hold_request(ghost_slot);
            pending_full_recording = full_recording;
            request_map(id);
        } else {
            open_replay(path, action, ghost_slot, full_recording);
        }
    };
    start_tutorial = [&](const std::string &lesson, bool demo) {
        if (!core || map_id != native::TutorialRunner::map_id || !tutorial_runner.lesson)
            throw std::runtime_error("Load the tutorial map before starting a lesson");
        tutorial_runner.start(lesson, core.get(), ghosts);
        active_track = lesson == "final" ? 1 : 0;
        reset();
        tutorial_runner.set_keys(input_timeline.binds());
        score_notice.clear();
        if (demo) {
            tutorial_runner.load_demo(core.get(), assets, active_style, ghosts);
            renderer->register_ghost(0, ghosts.handle, ghosts.info);
            hud.extras.ghost(ghosts.info);
            tutorial_runner.begin_demo(lesson, curr.tick, ghosts);
        }
        std::cout << "Native tutorial " << lesson << (demo ? " demonstration" : " lesson")
                  << (lesson == "final" ? "; ranked final course\n" : "; ranked recording disabled\n");
        show_menu(false);
    };
    auto gauntlet_action = [&](const nlohmann::json &message) {
        const auto id = message.at("id").is_null() ? std::string() : message.at("id").get<std::string>();
        if (id.size() > 128) throw std::runtime_error("Invalid gauntlet id");
        const auto map = message.value("map", std::string());
        if (!map.empty() && !native::valid_map_id(map)) throw std::runtime_error("Invalid gauntlet map");
        const auto progress = message.value("progress", nlohmann::json(nullptr));
        if (!progress.is_null()) {
            if (!progress.is_object()) throw std::runtime_error("Invalid gauntlet progress");
            const auto idx = progress.at("idx").get<unsigned>(), maps = progress.at("maps").get<unsigned>();
            const auto before = progress.at("before").get<double>();
            if (!maps || maps > 1000 || idx >= maps || !std::isfinite(before) || before < 0)
                throw std::runtime_error("Invalid gauntlet progress");
            if (!progress.at("pbSplit").is_null()) {
                const auto pb = progress.at("pbSplit").get<double>();
                if (!std::isfinite(pb) || pb < 0) throw std::runtime_error("Invalid gauntlet split");
            }
        }
        const bool restart = !id.empty() && core
                             && (practice.active || viewer.active || active_style != "autohop" || active_track != 0);
        gauntlet_id = id;
        gauntlet_map = id.empty() ? std::string() : map;
        gauntlet_progress = id.empty() ? nlohmann::json(nullptr) : progress;
        if (!id.empty()) {
            third_person = false;
            practice.clear(core.get());
            kept_checkpoints.new_visit();
            selected_style = "autohop";
            active_track = 0;
            if (restart) reset();
        } else if (core) {
            // After a gauntlet the kept checkpoints come back, as on leaving the website's gauntlet page.
            kept_checkpoints.come_back(
                    practice,
                    core.get(),
                    map_id,
                    selected_style,
                    active_track,
                    prefs.practice_keep_checkpoints && practice_reason().empty(),
                    json_writer
            );
        }
    };
    uint32_t last_slot = 3, observed_slot = 3;
    auto held_action = [&](const std::string &action) {
        return input_timeline.binds().held_action(action, held_codes);
    };
    auto weapon_context = [&]() {
        return native::WeaponMenuContext{
                settings.physics,
                practice.active || zones.empty(),
                viewer.active,
                room.spectator_target.has_value(),
                practice.noclip
        };
    };
    auto act = native::RecoverableAction(
            [&](const std::string &action, bool wheel = false, bool instant = false) {
                if (action == "console") {
                    show_menu(true);
                    if (menu && menu_ready)
                        menu->evaluate_js(
                                "window.dispatchEvent(new "
                                "CustomEvent('bunnyhop:native-console-open',{detail:{fromGame:true}}))"
                        );
                    return;
                }
                if (action.starts_with("tas")) {
                    if (!core
                        || !native::tas_playing(
                                active_style,
                                viewer.active,
                                room.spectator_target.has_value(),
                                free_cameras.freecam.active()
                        ))
                        return;
                    if (action == "tasStrafer") {
                        preferences["tasStrafer"] = tas.next_mode();
                        tas.settings(preferences);
                        menu_state.settings_changed();
                        json_writer.write(cache / "settings.json", preferences);
                    } else if (action == "tasWatch") {
                        if (recorder.ended && recorder.saved && !recorder.path.empty())
                            request_replay(native::data_location::from_utf8(recorder.path), "play");
                    } else {
                        const bool finished = recorder.ended && recorder.saved && !recorder.path.empty();
                        if ((action == "tasBack" || (action == "tasRewind" && !finished))
                            && (practice.noclip || !tas.range(core.get())))
                            toast(action == "tasBack" ? "Can't go back here. Load a checkpoint or restart first."
                                                      : "Can't rewind here. Load a checkpoint or restart first.",
                                  2500);
                        tas.clock.key(action, finished);
                    }
                    return;
                }
                if (action == "jumpToggle") {
                    if (free_cameras.freecam.active()) {
                        toast("Hold jump is off in freecam.");
                        return;
                    }
                    BhSettings jump_style{};
                    if (!bh_style_settings(active_style.c_str(), &jump_style) || !jump_style.autohop) {
                        toast(active_style + " has no autohop: holding jump does nothing. Jump for each hop.");
                        return;
                    }
                    input.jump_toggle = !input.jump_toggle;
                    hud.echo(input.jump_toggle ? "Hold jump on" : "Hold jump off");
                    return;
                }
                if (action == "chat" || action == "commandChat") {
                    open_chat(action == "commandChat");
                    return;
                }
                if (action == "scoreboard") return;
                if (action == "spectatorNext" || action == "spectatorPrevious") {
                    room_control({{"action", action == "spectatorNext" ? "next" : "previous"}});
                    return;
                }
                if (action == "spectatorMode") {
                    if (free_cameras.picker.open())
                        free_cameras.picker.close();
                    else if (!room.id.empty() && !free_cameras.picker.show(room.display(), room.spectator_target))
                        chat.push("Nobody to spectate yet.", "", "local", epoch_ms() / 1000.);
                    numbered_menus.opened(native::NumberedMenus::Menu::spectate);
                    return;
                }
                if (action == "freecam") {
                    const bool lesson = tutorial_runner.lesson && tutorial_runner.lesson->is_active();
                    const native::FreecamPlace place{core != nullptr, lesson || tutorial_practice(), viewer.active};
                    const bool inspecting = held_action("inspect");
                    const auto refusal = free_cameras.toggle(room.spectator_target.has_value(), place, free_look_input);
                    if (!refusal.empty()) toast(std::string(refusal));
                    // An inspect held on the way in lets go there, as the other keys do.
                    if (free_cameras.freecam.active() && inspecting && core) {
                        bh_record_inspect(core.get(), 4);
                        if (renderer) renderer->inspect_held(false);
                    }
                    return;
                }
                // The body takes no input while freecam flies, so nothing that acts through it.
                if (free_cameras.freecam.active() && native::freecam_blocks_action(action)) return;
                if (room.spectator_target
                    && (action == "restart" || action == "restartMain" || action == "restartBonus")) {
                    if (menu && menu_ready) menu->evaluate_js(native::spectate_script(std::nullopt));
                    return;
                }
                if (action == "thirdPerson") {
                    if (viewer.active) {
                        viewer.camera.set_mode(viewer.camera.mode == "eye" ? "chase" : "eye");
                        return;
                    }
                    if (room.spectator_target) {
                        free_cameras.spectator.toggle_chase(free_look_input);
                        return;
                    }
                    if (!core) return;
                    BhRunState timing{};
                    bh_run_state(core.get(), &timing);
                    if (!third_person && !gauntlet_id.empty()) {
                        toast("No third person during a gauntlet.");
                        return;
                    }
                    if (!third_person && timing.status == 1 && !practice.active && !turn_admission.local_only
                        && !zones.empty()) {
                        toast("No third person during a timed run.");
                        return;
                    }
                    third_person = !third_person;
                    if (third_person) {
                        const bool counted = !practice.active;
                        practice_use("camera");
                        const auto &codes = preferences.at("binds").at("thirdPerson");
                        const auto key = codes.empty() ? "" : native::hud_key_label(codes[0].get<std::string>());
                        toast(native::third_person_line(key, counted), 4000);
                    } else {
                        if (timing.status == 0 && practice.tool == "camera" && !practice.mode) reset();
                        hud.echo("First person");
                    }
                    return;
                }
                if (action == "flashlight") {
                    native::toggle_graphics_flashlight(preferences, flashlight);
                    menu_state.settings_changed();
                    json_writer.write(cache / "settings.json", preferences);
                    return;
                }
                if (action == "nextTrack") {
                    audio.music_control("next");
                    return;
                }
                if (action == "hudEditor") {
                    if (!core) {
                        toast("Load a map to edit the HUD layout");
                    } else {
                        hud_editor.open(preferences);
                        capture(false);
                    }
                    return;
                }
                if (action == "gunMenu") {
                    gun_menu.toggle();
                    numbered_menus.opened(native::NumberedMenus::Menu::guns);
                    return;
                }
                if (action == "showTriggers" || action == "showClips") {
                    const char *key = action == "showTriggers" ? "triggersVisible" : "clipsVisible";
                    const bool on = !preferences.at(key).get<bool>();
                    preferences[key] = on;
                    menu_state.settings_changed();
                    json_writer.write(cache / "settings.json", preferences);
                    apply_preferences();
                    hud.echo(
                            std::string(action == "showTriggers" ? "Triggers" : "Player clips")
                            + (on ? " shown" : " hidden")
                    );
                    return;
                }
                if (action == "keysOverlay") {
                    preferences["keysOverlay"] = !preferences.at("keysOverlay").get<bool>();
                    menu_state.settings_changed();
                    json_writer.write(cache / "settings.json", preferences);
                    apply_preferences();
                    return;
                }
                if (action == "viewmodel" || action == "hideUi" || action == "mute") {
                    const std::string key = action == "hideUi" ? "hud" : action == "mute" ? "muted" : "viewmodel";
                    preferences[key] = !preferences[key].get<bool>();
                    menu_state.settings_changed();
                    json_writer.write(cache / "settings.json", preferences);
                    apply_preferences();
                    return;
                }
                if (action == "mainMenu") {
                    BhRunState timing{};
                    if (core) bh_run_state(core.get(), &timing);
                    const auto result = leave_hold.press(
                            epoch_ms(),
                            !viewer.active
                                    && native::leave_requires_confirmation(
                                            timing.status, room.spectator_target.has_value()
                                    ),
                            !wheel
                    );
                    if (result == native::LeaveHold::Result::leave)
                        leave_map();
                    else if (result == native::LeaveHold::Result::ask)
                        toast("Main menu key again to leave");
                    return;
                }
                if (viewer.active) return;
                if (action == "setStart" || action == "clearStart") {
                    if (!core) return;
                    if (action == "clearStart") {
                        const bool had = start_points.clear(map_id, active_track);
                        // Standing on a practice spawn this attempt can't count anyway: back to the real start now.
                        const bool back = had && practice.active && practice.tool == "spawn";
                        if (back) reset();
                        toast(back  ? "Start point cleared. You're back at the real one."
                              : had ? "Start point cleared"
                                    : "No start point to clear");
                    } else {
                        if (tutorial_runner.lesson && tutorial_runner.lesson->is_active()) {
                            toast("Start points are unavailable in tutorial lessons");
                            return;
                        }
                        const auto problem =
                                native::start_point_problem(curr, practice.noclip || practice.infinite_flight.flying());
                        if (!problem.empty()) {
                            toast(problem);
                            return;
                        }
                        constexpr unsigned start_point_toast_ms = 3000, practice_spawn_toast_ms = 8000;
                        const auto save = native::plan_start_point(
                                curr, zones, active_track, practice.active || practice.infinite_flight.flew()
                        );
                        start_points.save(map_id, active_track, save.state, input.yaw(), input.pitch, save.practice);
                        toast(save.message, save.practice ? practice_spawn_toast_ms : start_point_toast_ms);
                    }
                    json_writer.write(cache / "start-points.json", start_points.points);
                    return;
                }
                if (action == "nextWeapon" || action == "prevWeapon") {
                    BhWeaponReport weapon{};
                    if (core && bh_weapon_report(core.get(), &weapon)) {
                        const uint32_t slot = weapon.active == weapon.primary && weapon.primary       ? 1
                                              : weapon.active == weapon.secondary && weapon.secondary ? 2
                                                                                                      : 3;
                        uint32_t next = slot;
                        for (int i = 0; i < 3; i++) {
                            next = action == "nextWeapon" ? next % 3 + 1 : (next + 1) % 3 + 1;
                            if (next == 3 || (next == 1 && weapon.primary) || (next == 2 && weapon.secondary)) break;
                        }
                        input.pulse = (input.pulse & ~(3u << 14)) | (next << 14);
                    }
                    return;
                }
                // Long run guard (run_guard.hpp): R / B / M as before, plus style, practice, noclip and teleports.
                if (const auto *guarded = instant ? nullptr : native::guarded_key(action)) {
                    BhRunState timing{};
                    if (core) bh_run_state(core.get(), &timing);
                    if (core) practice.segment_status(bh_segment_loads(core.get()), active_style == "tas");
                    native::KeyGuardContext context;
                    context.run = {timing.status == 1 ? timing.seconds : 0, practice.active};
                    context.prefs = {prefs.hold_restart, prefs.hold_restart_after_minutes};
                    context.acts = action == "cycleStyle" ? gauntlet_id.empty() : practice_reason().empty();
                    context.practice = &practice;
                    context.timed = timing.status == 1;
                    context.flight_allowed = native::InfiniteFlight::allowed(core.get());
                    const bool hold = native::key_hold_needed(*guarded, context);
                    if (!restart_guard.press(action, epoch_ms(), hold, timing.status == 1, wheel)) return;
                }
                if (action == "practice" || action == "noclip" || action == "cpSave" || action == "cpTeleport"
                    || action == "cpPrev" || action == "cpNext") {
                    practice_action(
                            action == "practice"     ? "toggle"
                            : action == "cpSave"     ? "save"
                            : action == "cpTeleport" ? "tele"
                            : action == "cpPrev"     ? "prev"
                            : action == "cpNext"     ? "next"
                                                     : "noclip",
                            true
                    );
                    return;
                }

                if (!gauntlet_id.empty() && (action == "restartBonus" || action == "cycleStyle")) {
                    toast("Gauntlets are Normal style on the main track.");
                    return;
                }
                if (action == "restart" || action == "restartMain") {
                    if (tutorial_runner.lesson && tutorial_runner.lesson->is_active())
                        start_tutorial(tutorial_runner.lesson->lesson_id(), tutorial_runner.demo);
                    else {
                        if (action == "restartMain") active_track = 0;
                        room.restart_or_return(map_id, viewer.active, reset, request_map);
                    }
                } else if (action == "restartBonus") {
                    std::set<uint32_t> tracks;
                    for (const auto &z : zones)
                        if (z.kind == 0 && z.track) tracks.insert(z.track);
                    if (!tracks.empty()) {
                        auto next = tracks.upper_bound(active_track);
                        active_track = next == tracks.end() ? *tracks.begin() : *next;
                        room.restart_or_return(map_id, viewer.active, reset, request_map);
                    }
                } else if (action == "cycleStyle") {
                    selected_style = std::string(native::next_menu_style(selected_style));
                    remember_style();
                    room.restart_or_return(map_id, viewer.active, reset, request_map);
                } else if (action == "slot1" || action == "slot2" || action == "slot3")
                    input.pulse = (input.pulse & ~(3u << 14)) | (uint32_t(action.back() - '0') << 14);
                else if (action == "lastWeapon")
                    input.pulse = (input.pulse & ~(3u << 14)) | (last_slot << 14);
                else if (action == "inspect") {
                    // The quiet check is yours only: a replay starts with the press that carries on into the tricks.
                    const bool private_press = renderer && renderer->inspect_press();
                    if (core && !private_press) bh_record_inspect(core.get(), 1);
                } else if (action == "drop")
                    input.pulse |= 1u << 12;
                else if (action == "reload")
                    input.pulse |= 1u << 13;
                else if (action == "giveUsp" || action == "giveGlock") {
                    kept_weapons.cancel();
                    input.pulse = (input.pulse & ~native::weapon_command_mask)
                                  | ((action == "giveUsp" ? 3u : 2u) << native::give_shift);
                }
            },
            toast
    );
    auto handle_code = native::RecoverableAction(
            [&](const std::string &code, bool down, bool repeat = false, bool wheel = false, uint64_t stamp = 0) {
                if (code.empty()) return;
                if (input_timeline.released_until_keyup(code, down, repeat)) return;
                // In a room with voice the push to talk key talks, even where it shares a key (X: teleport).
                if (room_bridge.voice().key(code, down, repeat)) return;
                // On a finish: Enter goes to the next map, and the item a run unlocked has a key of its own.
                if (down && !repeat && prefs.hud && !viewer.active && !hud_editor.active())
                    if (const auto press = native::FinishCard::press(hud, code, double(SDL_GetTicksNS()) / 1e9)) {
                        if (menu && menu_ready) menu->evaluate_js(*press);
                        return;
                    }
                std::string command_bind;
                // A menu or a map vote on screen has the digits, before any bind (web main.ts input.ownsKey).
                const bool menus_key =
                        numbered_menus.owns(code, down, room.vote_display.shown(), input_timeline.binds());
                if (down && !repeat && !menus_key) {
                    const auto binds = preferences.find("cmdBinds");
                    if (binds != preferences.end() && binds->is_object()) {
                        const auto found = binds->find(code);
                        if (found != binds->end() && found->is_string()) {
                            command_bind = found->get<std::string>();
                            active_command_binds[code] = command_bind;
                        }
                    }
                } else if (!down) {
                    const auto found = active_command_binds.find(code);
                    if (found != active_command_binds.end()) {
                        command_bind = found->second;
                        active_command_binds.erase(found);
                    }
                }
                if (!command_bind.empty()) {
                    if (menu && menu_ready) {
                        nlohmann::json detail{{"code", code}, {"down", down}, {"command", command_bind}};
                        menu->evaluate_js(
                                "window.dispatchEvent(new CustomEvent('bunnyhop:native-console-bind',{detail:"
                                + detail.dump() + "}))"
                        );
                    }
                    return;
                }
                if (down && !repeat)
                    for (const char *action : {"chat", "commandChat"})
                        for (const auto &key : input_timeline.binds().codes(action))
                            if (key == code) {
                                open_chat(std::string(action) == "commandChat");
                                return;
                            }
                if (const auto digit = native::menu_key(code, input_timeline.binds()); digit && down && !repeat)
                    hud.menu.press(unsigned(*digit));
                const auto menu_code = native::menu_code(code, input_timeline.binds());
                if (const auto pick = numbered_menus.copy_start.key(menu_code, down, repeat); pick.handled) {
                    if (pick.chosen && menu && menu_ready)
                        menu->evaluate_js(
                                "window.bunnyhopNativeMenu?.onCopyStartPlayer?.("
                                + (pick.slot ? std::to_string(*pick.slot) : "null") + ")"
                        );
                    return;
                }
                if (numbered_menus.closes_guns(code, down, repeat, input_timeline.binds())) return;
                if (const auto action = trigger_menu.key(menu_code, down, repeat)) {
                    if (!action->empty()) act(std::string(*action));
                    return;
                }
                if (gun_menu.open && down && !repeat && menu_code.starts_with("Digit")) {
                    const auto picked = gun_menu.key(menu_code.back() - '0', weapon_context());
                    if (!picked.refusal.empty()) toast(picked.refusal);
                    if (picked.weapon) {
                        kept_weapons.cancel();
                        input.pulse =
                                (input.pulse & ~native::weapon_command_mask) | (*picked.weapon << native::give_shift);
                    }
                    if (picked.handled) return;
                }
                if (native::handle_race_key(
                            menu_code, down, repeat, room_modes, race_picker, menu_script, menu.get(), menu_ready
                    ))
                    return;
                if (const auto pick = free_cameras.picker.key(menu_code, down, repeat); pick.handled) {
                    if (pick.watch && !room.spectator_target) {
                        // Long run guard (run_guard.hpp): watching someone ends your run, so a long one picks twice.
                        BhRunState timing{};
                        if (core) bh_run_state(core.get(), &timing);
                        const native::GuardRun run{timing.status == 1 ? timing.seconds : 0, practice.active};
                        const native::GuardPrefs guard_prefs{prefs.hold_restart, prefs.hold_restart_after_minutes};
                        if (native::guard_needed(native::GuardEffect::ends, false, run, guard_prefs)
                            && !spectate_again.confirm("spec", timing.start_tick, epoch_ms())) {
                            chat.push(native::spectate_again_line(run.run_seconds), "", "local", epoch_ms() / 1000.);
                            return;
                        }
                    }
                    if ((pick.watch || pick.stop) && menu && menu_ready)
                        menu->evaluate_js(native::spectate_script(pick.watch));
                    return;
                }
                const auto vote_digit = native::menu_key(code, input_timeline.binds());
                if (room.vote_display.shown() && !look_menu.open() && down && !repeat && vote_digit) {
                    const int pick = *vote_digit;
                    if (pick == 0) {
                        room.hide_vote();
                        return;
                    }
                    if (size_t(pick) <= room.vote_display.count) {
                        room.voted(pick - 1);
                        room_control({{"action", "vote"}, {"option", pick - 1}});
                        return;
                    }
                }
                if (practice.menu_open && down && !repeat && menu_code.starts_with("Digit")) {
                    const int pick = menu_code.back() - '0';
                    if (pick == 0) {
                        practice.menu_open = false;
                        return;
                    }
                    if (pick >= 1 && pick <= 8) {
                        if ((pick == 3 && practice.number() <= 1)
                            || (pick == 4 && practice.number() >= practice.checkpoints.size())
                            || (pick >= 7 && practice.checkpoints.empty()))
                            return;
                        const char *actions[] = {
                                "save", "tele", "prev", "next", "noclip", "keepVelocity", "delete", "clear"
                        };
                        practice_action(actions[pick - 1]);
                        return;
                    }
                }
                if (const auto look = look_menu.key(menu_code, down, repeat, preferences); look.handled) {
                    if (look.patch) {
                        preferences = native::patch_settings(preferences, *look.patch);
                        json_writer.write(cache / "settings.json", preferences);
                        apply_preferences();
                    }
                    return;
                }
                if (numbered_menus.owns(code, down, room.vote_display.shown(), input_timeline.binds())) return;
                if (room.spectator_target && down && !repeat
                    && free_cameras.spectator.changes_camera(code, input_timeline.binds())) {
                    free_cameras.spectator.cycle(free_look_input);
                    return;
                }
                if (!wheel) input.null_presses.edge(code, input_timeline.binds().of(code), down);
                const auto received = SDL_GetTicksNS();
                input_timeline.key(held_codes, code, down, wheel, stamp, received);
                if (input_timeline.stamps().source(native::EventStamps::kKeys).trusted)
                    frame_log.event(stamp, received);
                input.held = 0;
                uint32_t wheel_bits = 0, pressed_bits = 0;
                const auto bindings = input_timeline.binds().snapshot();
                for (const auto &binding : *bindings) {
                    const auto bit = binding.bit;
                    bool matching = false, held = false;
                    for (const auto &raw : binding.codes) {
                        const auto &key = raw;
                        matching |= key == code || (wheel && key == "MouseWheel");
                        held |= held_codes.contains(key);
                    }
                    if (bit) {
                        if (bit == native::attack2 && matching && down && !repeat && core && !viewer.active
                            && !room.spectator_target && !free_cameras.freecam.active()) {
                            BhWeaponReport weapon{};
                            if (bh_weapon_report(core.get(), &weapon)) scope.secondary(weapon.active);
                        }
                        if (wheel && matching && down)
                            wheel_bits |= bit;
                        else if (held)
                            input.held |= bit;
                        if (matching && down && !repeat && !wheel) pressed_bits |= bit;
                    } else if (matching && down && !repeat) {
                        if (native::tas_default_pause(binding.action, code)
                            && native::tas_playing(
                                    active_style,
                                    viewer.active,
                                    room.spectator_target.has_value(),
                                    free_cameras.freecam.active()
                            )
                            && input_timeline.binds().is_bound("tasPause", code))
                            continue;
                        act(binding.action, wheel);
                    }
                }
                if (wheel_bits) input_timeline.pulse(input, wheel_bits, stamp, SDL_GetTicksNS());
                // Key sounds play from the press itself, not the next tick, and only while you're the one moving.
                if (pressed_bits && core && !viewer.active && !room.spectator_target && !free_cameras.freecam.active())
                    audio.key_press(pressed_bits, active_style);
                input.held |= command_hold_bits();
                if (renderer)
                    native_render::surface_tool_key(
                            *renderer,
                            code,
                            down,
                            repeat,
                            curr,
                            input,
                            !viewer.active && !room.spectator_target && !free_cameras.freecam.active(),
                            toast
                    );
                if (wheel) held_codes.erase(code);
                // Freecam: F flies nothing, so no inspect reaches the view model or the replay's cosmetic trailer.
                const bool flying = free_cameras.freecam.active();
                const bool inspect = !flying && input_timeline.binds().held_action("inspect", held_codes);
                if (renderer) renderer->inspect_held(inspect);
                if (core && !flying && input_timeline.binds().is_bound("inspect", code))
                    bh_record_inspect(core.get(), down ? 3 : 4);
            },
            toast
    );
    refresh_replays();
    if (!opt.map.empty()) {
        nlohmann::json detail;
        const auto sidecar = native::data_location::from_utf8(opt.map).replace_extension(".zones.json");
        if (std::filesystem::exists(sidecar)) detail["zones"] = nlohmann::json::parse(native::read_text(sidecar));
        load_map(
                opt.map,
                opt.content_root,
                native::data_location::utf8(native::data_location::from_utf8(opt.map).stem()),
                detail
        );
    }
    if (!opt.online_map.empty() && opt.menu_smoke.empty()) request_map(opt.online_map);
    if (tutorial_runner.lesson) {
        const auto lesson = pending_tutorial.empty() ? "jump" : pending_tutorial;
        start_tutorial(lesson, pending_tutorial_demo);
        pending_tutorial.clear();
    }
    if (menu)
        show_menu(true);
    else if (!opt.hidden)
        capture(true);
    if (!opt.replay.empty() && opt.runtime_smoke.empty()) request_replay(data_location::from_utf8(opt.replay), "play");
    if (!opt.runtime_smoke.empty()) {
        return native::RuntimeSmoke(
                       {opt,
                        core,
                        renderer,
                        menu,
                        gl,
                        hud,
                        window.get(),
                        input,
                        curr,
                        prev,
                        practice,
                        third_person,
                        map_id,
                        active_style,
                        selected_style,
                        active_track,
                        gauntlet_id,
                        viewer,
                        leave_hold,
                        download,
                        progress_mutex,
                        loading,
                        heartbeat,
                        room,
                        zones,
                        pending_replay,
                        pending_action,
                        pending_tutorial,
                        dt},
                       {load_map,
                        practice_reason,
                        act,
                        reset,
                        practice_action,
                        gauntlet_action,
                        open_replay,
                        seek_playback,
                        leave_map,
                        apply_room_event}
        )
                .run();
    }
    auto title_time = Clock::now(), ui_time = title_time, started = title_time;
    uint64_t frame = 0, title_frames = 0;
    // BUNNYHOP_INPUT_LOG=path writes one line per tick: what that tick got from
    // the mouse and keyboard, and the frame it ran in. Off unless asked for.
    std::ofstream input_log;
    uint64_t input_frame = 0;
    if (const char *log_path = std::getenv("BUNNYHOP_INPUT_LOG"); log_path && *log_path) {
        input_log.open(log_path, std::ios::trunc);
        if (input_log)
            input_log << "tick,frame,frame_ms,sim_ms,counts,pending,keys,speed,grounded,jumped\n";
        else
            std::cerr << "Could not open BUNNYHOP_INPUT_LOG\n";
    }
    double input_frame_ms = 0;
    native::MouseDiagnostics mouse_diagnostics;
    room_bridge.bind_presence(opt, menu.get(), menu_ready, show_menu);
    auto &discord = room_bridge.discord;
    const bool discord_allowed = room_bridge.discord_allowed;
    if (!opt.room_smoke.empty()) return native::run_room_smoke(opt, window.get(), gl, game, hud);
    if (!opt.presentation_smoke.empty()) {
        return native::run_presentation_smoke(opt, window.get(), gl, game, hud);
    }
    std::unique_ptr<native::BudgetScript> budget_script;
    if (!opt.budget_script.empty())
        budget_script = std::make_unique<native::BudgetScript>(
                data_location::from_utf8(opt.budget_script), data_location::from_utf8(opt.budget_output)
        );
    const std::function<void()> open_menu = [&] {
        show_menu(true);
    };
    native::VideoSmoke video_smoke({opt, game, viewer, curr, prev, camera_controls, preferences});
    video_smoke.begin();
    while (running) {
        const auto frame_started = Clock::now();
        const auto frame_ns = SDL_GetTicksNS();
        frame_log.close_frame(frame_diagnostics, frame_ns, recorder.diagnostics.running());
        frame_diagnostics.start_frame(frame_ns, prefs.mouse_diagnostics);
        frame_log.changed.map_load = map_preparing || download.valid();
        const auto presentation = low_latency.technique();
        const bool vsync = prefs.vsync;
        const auto latency_mode = native::low_latency_mode(prefs.low_latency_mode);
        recorder.diagnostics.frame(SDL_GetTicksNS(), input_timeline.queue());
        if (const auto failure = json_writer.take_error()) {
            std::cerr << "Could not save " << *failure << '\n';
            toast("Could not save " + *failure);
        }
        if (window_dirty && Clock::now() >= window_save_due) save_window();
        video.poll_probe();
        if (const auto refused = low_latency_control.update(
                    low_latency,
                    window.get(),
                    prefs.low_latency_mode,
                    prefs.fps_limit,
                    prefs.reflex_flash,
                    opt.frames || !opt.runtime_smoke.empty()
            ))
            toast(*refused, 6000);
        if (const auto failure = low_latency.take_failure()) toast("Low latency mode is off: " + *failure, 6000);
        play_priority.update(core && captured && focused && (!menu || !menu->visible()));
        // Reflex sleeps here, before input is read, and marks the input sample; InputTimeline reads it as before.
        frame_diagnostics.mark(native::FrameDiagnostics::kOther, SDL_GetTicksNS());
        low_latency.frame_start();
        const uint64_t mouse_pump_start = SDL_GetTicksNS();
        frame_diagnostics.mark(native::FrameDiagnostics::kGpuWait, mouse_pump_start);
        if (input_backend.begin(
                    prefs.input_backend,
                    captured && focused && !chat.active && !menu_cursor.held() && !viewer.active
                            && !room.spectator_target
            )) {
            SDL_FlushEvent(SDL_EVENT_MOUSE_MOTION);
        }
        mouse_diagnostics.source(mouse_pump_start, input_backend.name(), input_backend.timestamp_kind());
        const double pump_tick_seconds = viewer.active ? viewer.session.range.tick_interval : dt;
        const uint64_t pump_tick_ns = uint64_t(std::llround(pump_tick_seconds * 1e9));
        auto pump_schedule = input_scheduler;
        pump_schedule.frame(mouse_pump_start, true, pump_tick_ns);
        input_timeline.begin_pump(input, mouse_pump_start, pump_schedule, pump_tick_ns);
        mouse_diagnostics.begin(
                mouse_pump_start,
                prefs.mouse_diagnostics && captured && focused && !chat.active && !menu_cursor.held() && !viewer.active
        );
        bool had_input_activity = false;
        SDL_Event event;
        while (input_backend.poll(event)) {
            if (event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_MOUSE_BUTTON_DOWN
                || event.type == SDL_EVENT_MOUSE_MOTION || event.type == SDL_EVENT_MOUSE_WHEEL
                || event.type == SDL_EVENT_TEXT_INPUT)
                had_input_activity = true;
            if (display_tryout.event(event)) continue;
            if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN && event.button.button == SDL_BUTTON_LEFT && captured)
                low_latency.trigger_flash();
            if (hud_editor.active()) {
                int pixels_w = 0, pixels_h = 0;
                SDL_GetWindowSizeInPixels(window.get(), &pixels_w, &pixels_h);
                const float density = SDL_GetWindowPixelDensity(window.get());
                const auto area =
                        renderer ? native::hud_area(renderer->output_view(pixels_w, pixels_h), pixels_w, pixels_h)
                                 : native::HudArea{0, 0, pixels_w, pixels_h};
                if (hud_editor.event(native::hud_area_event(event, area, density), hud, density, hud_editor_bind))
                    continue;
            }
            switch (event.type) {
                case SDL_EVENT_QUIT:
                    running = false;
                    break;
                case SDL_EVENT_WINDOW_CLOSE_REQUESTED:
                    if (event.window.windowID == SDL_GetWindowID(window.get())) running = false;
                    break;
                case SDL_EVENT_WINDOW_MOVED:
                case SDL_EVENT_WINDOW_RESIZED:
                case SDL_EVENT_WINDOW_MAXIMIZED:
                case SDL_EVENT_WINDOW_RESTORED:
                    if (event.type == SDL_EVENT_WINDOW_RESTORED) window_modes.resumed(preferences);
                    if (event.window.windowID == SDL_GetWindowID(window.get())) {
                        window_dirty = true;
                        window_save_due = Clock::now() + std::chrono::milliseconds(500);
                    }
                    break;
                case SDL_EVENT_WINDOW_FOCUS_LOST:
                    frame_log.changed.focus = true;
                    ++frame_diagnostics.focus_losses;
                    if (!menu || !menu->visible()) window_controller.focus_lost(preferences);
                    focused = false;
                    window_modes.focus_lost(SDL_GetWindowFlags(window.get()) & SDL_WINDOW_MINIMIZED);
                    show_menu(true, true);
                    break;
                case SDL_EVENT_WINDOW_FOCUS_GAINED:
                    frame_log.changed.focus = true;
                    focused = true;
                    window_modes.resumed(preferences);
                    // Keyboard focus back to the open menu.
                    if (menu && menu->visible()) menu->set_visible(true);
                    if (resume_wanted && (!menu || !menu->visible()))
                        capture(!(viewer.active && viewer.controls.visible));
                    break;
                case SDL_EVENT_WINDOW_MINIMIZED:
                    window_modes.minimized();
                    break;
                case SDL_EVENT_WINDOW_EXPOSED:
                    idle_redraw.exposed();
                    break;
                case SDL_EVENT_WINDOW_DISPLAY_CHANGED:
                case SDL_EVENT_WINDOW_DISPLAY_SCALE_CHANGED:
                case SDL_EVENT_DISPLAY_CURRENT_MODE_CHANGED:
                case SDL_EVENT_DISPLAY_ADDED:
                case SDL_EVENT_DISPLAY_REMOVED:
                    frame_log.changed.presentation = true;
                    window_modes.display_changed();
                    display_catalog.refresh(window.get());
                    break;
                case SDL_EVENT_WINDOW_ENTER_FULLSCREEN:
                case SDL_EVENT_WINDOW_LEAVE_FULLSCREEN:
                    frame_log.changed.presentation = true;
                    display_catalog.refresh(window.get());
                    break;
                case SDL_EVENT_KEY_DOWN:
                case SDL_EVENT_KEY_UP: {
                    const bool down = event.type == SDL_EVENT_KEY_DOWN;
                    const bool menu_shown = menu && menu->visible();
                    const auto routed = input_timeline.key_event(
                            event.key.scancode,
                            down,
                            event.key.repeat,
                            native::game_owns_keyboard(menu_shown, menu && menu->supports_backdrop())
                    );
                    if (!routed) break;
                    const bool repeat = *routed;
                    if (down && !repeat && event.key.scancode == SDL_SCANCODE_F10) {
                        show_menu(true);
                        if (!menu) toast(native::menu_unavailable_text(menu_failure), 6000);
                        menu_script.open(
                                menu.get(), menu_ready, "window.bunnyhopNativeMenu?.open?.('settings','display')"
                        );
                        break;
                    }
                    if (down && !repeat && event.key.scancode == SDL_SCANCODE_RETURN
                        && (event.key.mod & SDL_KMOD_ALT)) {
                        save_window();
                        if (!video.preparing()) {
                            if (auto changed = window_modes.toggle(preferences)) {
                                preferences = std::move(*changed);
                                menu_state.settings_changed();
                                json_writer.write(cache / "settings.json", preferences);
                            } else {
                                error = window_controller.error();
                            }
                        }
                        break;
                    }
                    if (video.preparing()) {
                        if (down && event.key.scancode == SDL_SCANCODE_ESCAPE) {
                            stop_camera_preparation();
                            refresh_playback_pose();
                        }
                        break;
                    }
                    if (chat.active) {
                        if (down) {
                            if (!chat.composition.empty()) {
                                if (event.key.scancode == SDL_SCANCODE_ESCAPE) {
                                    SDL_ClearComposition(window.get());
                                    chat.composition.clear();
                                }
                                break;
                            }
                            const bool shortcut = (event.key.mod & (SDL_KMOD_CTRL | SDL_KMOD_GUI)) != 0;
                            const bool extend = (event.key.mod & SDL_KMOD_SHIFT) != 0;
                            if (event.key.scancode == SDL_SCANCODE_ESCAPE)
                                close_chat();
                            else if (event.key.scancode == SDL_SCANCODE_RETURN
                                     || event.key.scancode == SDL_SCANCODE_KP_ENTER) {
                                if (chat.composition.empty()) {
                                    const auto text = chat.submit();
                                    close_chat();
                                    if (native::race_menu_command(text)) {
                                        race_picker.open(room.display(), zones);
                                        numbered_menus.opened(native::NumberedMenus::Menu::race);
                                        if (!race_picker.count) toast("No other players to race.");
                                        if (menu_cursor.hold(numbered_menus.chat_menu_open(), captured && focused))
                                            native::show_menu_cursor(window.get(), true);
                                    } else if (!text.empty() && menu && menu_ready) {
                                        // The run clock first: typed commands that end or taint a long run ask first.
                                        BhRunState timing{};
                                        if (core) bh_run_state(core.get(), &timing);
                                        if (core)
                                            practice.segment_status(
                                                    bh_segment_loads(core.get()), active_style == "tas"
                                            );
                                        menu->evaluate_js(
                                                native::run_clock_script(
                                                        timing, practice, native::InfiniteFlight::allowed(core.get())
                                                )
                                                + "window.bunnyhopNativeMenu?.onChatSubmit?.("
                                                + nlohmann::json(text).dump() + ")"
                                        );
                                    }
                                }
                            } else if (shortcut && event.key.scancode == SDL_SCANCODE_V) {
                                char *text = SDL_GetClipboardText();
                                if (text) {
                                    chat.insert(text);
                                    SDL_free(text);
                                    chat_suggest();
                                }
                            } else if (shortcut && event.key.scancode == SDL_SCANCODE_C)
                                SDL_SetClipboardText(chat.selected_text().c_str());
                            else if (shortcut && event.key.scancode == SDL_SCANCODE_X) {
                                const auto selected = chat.selected_text();
                                if (!selected.empty()) {
                                    SDL_SetClipboardText(selected.c_str());
                                    chat.erase();
                                    chat_suggest();
                                }
                            } else if (shortcut && event.key.scancode == SDL_SCANCODE_A)
                                chat.select_all();
                            else if (event.key.scancode == SDL_SCANCODE_BACKSPACE) {
                                chat.backspace();
                                chat_suggest();
                            } else if (event.key.scancode == SDL_SCANCODE_DELETE) {
                                chat.erase();
                                chat_suggest();
                            } else if (event.key.scancode == SDL_SCANCODE_LEFT)
                                chat.visual_move(false, hud.chat_carets(chat.input), extend);
                            else if (event.key.scancode == SDL_SCANCODE_RIGHT)
                                chat.visual_move(true, hud.chat_carets(chat.input), extend);
                            else if (event.key.scancode == SDL_SCANCODE_HOME)
                                chat.home(extend);
                            else if (event.key.scancode == SDL_SCANCODE_END) {
                                chat.end(extend);
                                chat.scroll_bottom();
                            } else if (event.key.scancode == SDL_SCANCODE_PAGEUP)
                                chat.scroll(8);
                            else if (event.key.scancode == SDL_SCANCODE_PAGEDOWN)
                                chat.scroll(-8);
                            else if (event.key.scancode == SDL_SCANCODE_UP) {
                                chat.history_step(-1);
                                chat_suggest();
                            } else if (event.key.scancode == SDL_SCANCODE_DOWN) {
                                chat.history_step(1);
                                chat_suggest();
                            } else if (event.key.scancode == SDL_SCANCODE_TAB) {
                                chat.complete();
                                chat_suggest();
                            }
                        }
                        break;
                    }
                    if (viewer.active && !menu_shown && event.key.scancode == SDL_SCANCODE_TAB) {
                        if (viewer.controls.toggle_from_key(down, repeat)) {
                            capture(!viewer.controls.visible);
                        }
                        break;
                    }
                    if (down && !repeat) {
                        if (viewer.active && (!menu || !menu->visible()) && event.key.scancode == SDL_SCANCODE_SPACE) {
                            replay_action(native::ReplayControls::Action::pause);
                            break;
                        }
                        if (viewer.active && !menu_shown
                            && (event.key.scancode == SDL_SCANCODE_LEFT || event.key.scancode == SDL_SCANCODE_RIGHT)) {
                            viewer.paused = true;
                            const uint32_t target = event.key.scancode == SDL_SCANCODE_LEFT
                                                            ? (curr.tick ? curr.tick - 1 : 0)
                                                            : curr.tick + 1;
                            viewer.controls.pending = viewer.session.range.clamp(target);
                            break;
                        }
                        if (event.key.scancode == SDL_SCANCODE_ESCAPE && (menu_cursor.held() || look_menu.open())) {
                            // A menu from chat, and !bright's, close first and the game takes the mouse back.
                            numbered_menus.close_all();
                            break;
                        }
                        if (event.key.scancode == SDL_SCANCODE_ESCAPE) {
                            // Esc pauses, and the guns menu doesn't wait behind the pause (web weapon-commands.ts).
                            gun_menu.close();
                            show_menu(!menu || !menu->visible());
                        }
                    }
                    if (captured) {
                        const auto code = native::key_code(event.key.scancode);
                        handle_code(code, down, repeat, false, event.key.timestamp);
                    }
                    break;
                }
                case SDL_EVENT_TEXT_INPUT:
                    if (chat.active) {
                        chat.insert(event.text.text);
                        chat_suggest();
                    }
                    break;
                case SDL_EVENT_TEXT_EDITING:
                    if (chat.active) chat.composition = native::Chat::clean(event.edit.text, 512);
                    break;
                case SDL_EVENT_MOUSE_MOTION: {
                    const uint64_t received = SDL_GetTicksNS();
                    const bool native_motion = input_backend.native_event();
                    const bool trusted_stamp =
                            native_motion || input_timeline.stamps().source(native::EventStamps::kMotion).trusted;
                    const uint64_t motion_stamp = trusted_stamp ? event.motion.timestamp : received;
                    const bool pointer_out = chat.active || menu_cursor.held();
                    if (captured && focused && !pointer_out && !viewer.active && !room.spectator_target
                        && !input_timeline.diverted()) {
                        recorder.diagnostics.motion(motion_stamp, received, event.motion.xrel, event.motion.yrel);
                        if (trusted_stamp) frame_log.event(motion_stamp, received);
                    }
                    if (mouse_diagnostics.active && captured && focused && !pointer_out) {
                        mouse_diagnostics.motion(motion_stamp, received);
                    }
                    if (video.preparing()) {
                        viewer.controls.dragging = false;
                        viewer.orbit_drag = false;
                        break;
                    }
                    if (viewer.active && viewer.controls.dragging && !chat.active && (!menu || !menu->visible())) {
                        int width = 0;
                        int height = 0;
                        SDL_GetWindowSizeInPixels(window.get(), &width, &height);
                        const auto geometry = native::HudGeometry(width, height, 100);
                        const float x = event.motion.x * SDL_GetWindowPixelDensity(window.get()) / geometry.scale;
                        viewer.controls.motion(
                                native::ReplayControls::layout(geometry.width, geometry.height),
                                x,
                                viewer.session.range.to
                        );
                        break;
                    }
                    if (chat.active && chat_drag) {
                        const float scale = SDL_GetWindowPixelDensity(window.get());
                        if (const auto byte =
                                    hud.chat_input_byte(event.motion.x * scale, event.motion.y * scale, chat.input))
                            chat.position(*byte, true);
                    }
                    if (menu_cursor.held()) {
                        const auto area = native::window_hud_area(window.get(), renderer.get());
                        const float density = SDL_GetWindowPixelDensity(window.get());
                        menu_cursor.point(
                                native::hud_point(event.motion.x, event.motion.y, area, density, prefs.hud_scale)
                        );
                    }
                    if (captured && focused && !pointer_out) {
                        if (viewer.active && viewer.camera.mode == "free")
                            camera_controls.accumulate(event.motion.xrel, event.motion.yrel);
                        else if (viewer.active && viewer.camera.mode == "chase")
                            viewer.camera.orbit(event.motion.xrel, event.motion.yrel);
                        else if (!viewer.active) {
                            const auto &motion = event.motion;
                            input_timeline.motion(
                                    input,
                                    motion.timestamp,
                                    received,
                                    motion.xrel,
                                    motion.yrel,
                                    input_backend.native_event()
                            );
                        }
                    }
                    break;
                }
                case SDL_EVENT_MOUSE_BUTTON_DOWN:
                case SDL_EVENT_MOUSE_BUTTON_UP: {
                    if (video.preparing()) {
                        viewer.controls.dragging = false;
                        viewer.orbit_drag = false;
                        break;
                    }
                    const bool down = event.type == SDL_EVENT_MOUSE_BUTTON_DOWN;
                    if (viewer.active && !chat.active && (!menu || !menu->visible())
                        && event.button.button == SDL_BUTTON_RIGHT && (viewer.controls.visible || viewer.orbit_drag)) {
                        viewer.orbit_drag = down;
                        capture(down);
                        break;
                    }
                    if (viewer.active && viewer.controls.visible && !chat.active && (!menu || !menu->visible())
                        && event.button.button == SDL_BUTTON_LEFT) {
                        int width = 0;
                        int height = 0;
                        SDL_GetWindowSizeInPixels(window.get(), &width, &height);
                        const auto geometry = native::HudGeometry(width, height, 100);
                        const float scale = SDL_GetWindowPixelDensity(window.get()) / geometry.scale;
                        replay_action(viewer.controls.pointer(
                                native::ReplayControls::layout(geometry.width, geometry.height),
                                event.button.x * scale,
                                event.button.y * scale,
                                viewer.session.range.to,
                                down
                        ));
                        break;
                    }
                    if (chat.active) {
                        if (event.button.button == SDL_BUTTON_LEFT) {
                            chat_drag = false;
                            if (down && chat.composition.empty()) {
                                const float scale = SDL_GetWindowPixelDensity(window.get()), x = event.button.x * scale,
                                            y = event.button.y * scale;
                                if (const auto byte = hud.chat_input_byte(x, y, chat.input)) {
                                    chat.position(*byte, (SDL_GetModState() & SDL_KMOD_SHIFT) != 0);
                                    chat_drag = true;
                                } else if (const auto target = hud.chat_hit(x, y, chat.viewport(epoch_ms() / 1000.))) {
                                    close_chat();
                                    show_menu(true);
                                    if (menu && menu_ready)
                                        menu->evaluate_js(
                                                "window.bunnyhopNativeMenu?.onChatLink?.("
                                                + nlohmann::json(target->url).dump() + ")"
                                        );
                                }
                            }
                        }
                        break;
                    }
                    if (menu_cursor.held()) {
                        // The held menu's rows take the click as their digits; a click away closes the menu.
                        if (!down || event.button.button != SDL_BUTTON_LEFT) break;
                        const auto area = native::window_hud_area(window.get(), renderer.get());
                        const float density = SDL_GetWindowPixelDensity(window.get());
                        const auto at =
                                native::hud_point(event.button.x, event.button.y, area, density, prefs.hud_scale);
                        const auto click = numbered_menus.click(area.width, area.height, prefs.hud_scale, at);
                        const auto patch = click.brightness ? look_menu.brightness_patch(*click.brightness, preferences)
                                                            : std::nullopt;
                        if (click.code)
                            handle_code(*click.code, true);
                        else if (patch) {
                            preferences = native::patch_settings(preferences, *patch);
                            json_writer.write(cache / "settings.json", preferences);
                            apply_preferences();
                        } else if (click.outside)
                            numbered_menus.close_all();
                        break;
                    }
                    if (!captured && down && focused && (!menu || !menu->visible()) && core) {
                        capture(true);
                        break;
                    }
                    if (captured && !chat.active) {
                        const auto code = native::mouse_code(event.button.button);
                        const bool custom = input_timeline.binds().custom_mouse_binding(code);
                        if (!custom && room.spectator_target && down
                            && (event.button.button == SDL_BUTTON_LEFT || event.button.button == SDL_BUTTON_RIGHT))
                            room_control({{"action", event.button.button == SDL_BUTTON_LEFT ? "next" : "previous"}});
                        else if (!custom && room.spectator_target && down && event.button.button == SDL_BUTTON_MIDDLE)
                            free_cameras.spectator.cycle(free_look_input);
                        else {
                            const auto code = native::mouse_code(event.button.button);
                            handle_code(code, down, false, false, event.button.timestamp);
                        }
                    }
                    break;
                }
                case SDL_EVENT_MOUSE_WHEEL: {
                    if (chat.active) {
                        chat.scroll(event.wheel.y > 0 ? 3 : event.wheel.y < 0 ? -3 : 0);
                        break;
                    }
                    if (captured && viewer.active && viewer.camera.mode == "chase" && event.wheel.y != 0) {
                        viewer.camera.zoom_by(std::pow(1.12, -event.wheel.y));
                        break;
                    }
                    const bool shift_held = (SDL_GetModState() & SDL_KMOD_SHIFT) != 0;
                    const float wheel = native::wheel_bind_amount(event.wheel.y, event.wheel.x, shift_held);
                    if (captured && !chat.active && wheel != 0
                        && free_cameras.wheel(wheel, room.spectator_target.has_value()))
                        break;
                    if (captured && !chat.active && wheel != 0)
                        handle_code(wheel > 0 ? "MWheelUp" : "MWheelDown", true, false, true, event.wheel.timestamp);
                    break;
                }
                default:
                    break;
            }
        }
        mouse_diagnostics.end(SDL_GetTicksNS(), mouse_pump_start);
        frame_diagnostics.mark(native::FrameDiagnostics::kPump, SDL_GetTicksNS());
        switch (menu_cursor.step(numbered_menus.chat_menu_open(), !focused || (menu && menu->visible()))) {
            case native::MenuCursor::Step::recapture:
                if (captured && !chat.active) native::show_menu_cursor(window.get(), false);
                break;
            case native::MenuCursor::Step::close_menus:
                numbered_menus.close_all();
                break;
            case native::MenuCursor::Step::keep:
                break;
        }
        if (auto layout = hud_editor.take_patch()) {
            try {
                preferences = native::patch_settings(preferences, *layout, false);
                json_writer.write(cache / "settings.json", preferences);
                apply_preferences();
            } catch (const std::exception &e) {
                toast(std::string("HUD layout: ") + e.what());
            }
        }
        if (hud_editor.take_closed() && focused && (!menu || !menu->visible()))
            capture(!(viewer.active && viewer.controls.visible));
        if (auto display = display_tryout.finish_due(preferences, window_modes, menu.get(), SDL_GetTicksNS())) {
            preferences = std::move(*display);
            json_writer.write(cache / "settings.json", preferences);
            apply_preferences();
            display_catalog.refresh(window.get());
        }
        if (had_input_activity) activity.input(std::chrono::duration<double>(Clock::now().time_since_epoch()).count());
        if (menu)
            for (const auto &raw :
                 budget_script ? budget_script->messages(menu->drain_messages()) : menu->drain_messages()) {
                try {
                    if (raw.size() > 12 * 1024 * 1024) throw std::runtime_error("Menu command too large");
                    auto message = nlohmann::json::parse(raw);
                    const auto type = message.at("type").get<std::string>();
                    if (type == "consoleChain") {
                        console_binds.enqueue(message);
                        native::dispatch_console_pulses(console_binds, menu.get(), act, renderer.get(), core.get());
                        refresh_command_holds();
                        continue;
                    }
                    if (type == "loadoutPreviewCancel") {
                        if (loadout_preview) loadout_preview->cancel(message.value("id", 0u));
                        continue;
                    }
                    if (type == "loadoutPreview") {
                        if (loadout_preview && menu->visible() && raw.size() <= 8192)
                            loadout_preview->request(std::move(message));
                        continue;
                    }
                    if (type == "avatarRender") {
                        avatar_service.request(message);
                        continue;
                    }
                    if (type == "avatarClose") {
                        avatar_service.close();
                        continue;
                    }
                    if (type == "practiceFromReplay" && video.preparing()) {
                        menu->evaluate_js(
                                "window.bunnyhopNativeMenu?.onPracticeFromReplayResult?.("
                                + native::practice_from_replay_reply(
                                          false, "Wait for the auto-director's cameras before continuing as practice."
                                )
                                          .dump()
                                + ")"
                        );
                        continue;
                    }
                    if (video.preparing() && type != "videoExport" && type != "ready" && type != "update"
                        && type != "audioCue" && type != "music" && type != "quit" && type != "menuLog") {
                        if (type == "settings")
                            throw std::runtime_error("Wait for the auto-director's cameras before changing settings.");
                        if (type == "selectMap")
                            throw std::runtime_error("Wait for the auto-director's cameras before changing maps.");
                        continue;
                    }
                    const size_t limit = native::render_menu_message_limit(
                            type, native::hud_message_limit(type, native::menu_message_limit(type))
                    );
                    if (raw.size() > limit) throw std::runtime_error("Menu command exceeds its type limit");
                    if (type == "ready") {
                        menu_ready = true;
                        menu_state.reset();
                        backdrop_shown.clear();
                        backdrop_failed.clear();
                        backdrop_cut = false;
                        gameplay_backdrop_due = bool(core);
                        for (const auto &held : menu_handover.take_finishes())
                            menu->evaluate_js("window.bunnyhopNativeMenu?.onRunEvent?.(" + held.dump() + ")");
                        run_event({{"type", "reset"}});
                        if (!menu_handover.room.empty())
                            menu->evaluate_js(
                                    "window.bunnyhopNativeMenu?.joinRoom?.("
                                    + nlohmann::json(std::exchange(menu_handover.room, {})).dump() + ")"
                            );
                        std::cout << "Native menu ready: " << raw << '\n';
                        menu_script.ready(menu.get());
                        menu_files.menu_ready();
                    } else if (type == "resume" && core && !download.valid())
                        show_menu(false);
                    else if (type == "resume") {
                        std::cerr << "Resume ignored: " << (core ? "a map is loading" : "no map is up") << '\n';
                        // The menu thought a map was up. Tell it what is.
                        menu_state.reset();
                    } else if (type == "prefetchMap") {
                        if (message.at("map").is_null()) {
                            cancel_prefetch();
                            continue;
                        }
                        const auto map = message.at("map").get<std::string>(),
                                   sha = message.at("sha").get<std::string>();
                        if (!native::valid_map_id(map) || sha.size() != 64
                            || sha.find_first_not_of("0123456789abcdef") != std::string::npos)
                            throw std::runtime_error("Invalid map prefetch");
                        if (!opt.runtime_smoke.empty() || opt.frames || (!viewer.active && pending_action != "play"))
                            continue;
                        const auto key = map + ":" + sha;
                        if (key == prefetch_active || key == prefetch_done) continue;
                        cancel_prefetch();
                        prefetch_map = map;
                        prefetch_sha = sha;
                    } else if (type == "menuAppearance") {
                        menu_reduced_motion = message.value("reducedMotion", true);
                    } else if (type == "menuBackdrop") {
                        // Home only: ignored once a gameplay map is loading or loaded.
                        const auto &value = message.at("map");
                        const auto id = value.is_null() ? std::string() : value.get<std::string>();
                        if (!id.empty() && !native::valid_map_id(id))
                            throw std::runtime_error("Invalid backdrop map name");
                        std::string replay_path;
                        if (backdrop && !core && !download.valid() && !id.empty()) {
                            replay_path = local_backdrop_replay(id);
                            if (message.contains("replay")) try {
                                    const auto &replay = message.at("replay");
                                    const auto run_id = replay.at("runId").get<std::string>();
                                    if (run_id.empty() || run_id.size() > 128)
                                        throw std::runtime_error("Invalid PB run id");
                                    const auto bytes =
                                            native::decode_base64(replay.at("replayBase64").get<std::string>());
                                    char hash[65]{};
                                    if (!bh_sha256(bytes.data(), bytes.size(), hash))
                                        throw std::runtime_error("Cannot hash backdrop replay");
                                    std::filesystem::create_directories(cache / "backdrop");
                                    const auto path = cache / "backdrop" / (std::string(hash) + ".bhr");
                                    if (!std::filesystem::exists(path)) {
                                        std::ofstream out(path, std::ios::binary);
                                        out.write(reinterpret_cast<const char *>(bytes.data()), bytes.size());
                                        if (!out) throw std::runtime_error("Cannot cache backdrop replay");
                                    }
                                    valid_backdrop_replay(path, id);
                                    replay_path = native::data_location::utf8(path);
                                } catch (const std::exception &e) {
                                    std::cerr << "PB backdrop: " << e.what() << "; using local PB/tour\n";
                                }
                        }
                        if (backdrop && !core && !download.valid() && backdrop->request(id, replay_path)) {
                            backdrop_shown.clear();
                            backdrop_failed.clear();
                            backdrop_cut = false;
                            backdrop_source.clear();
                            // Released at the menu's request: no map to match against.
                            if (id.empty()) menu->evaluate_js("window.bunnyhopNativeBackdrop?.('none')");
                        }
                    } else if (type == "chatLine") {
                        auto label = [&](const char *key) {
                            return message.contains(key) && message[key].is_string() ? message[key].get<std::string>()
                                                                                     : std::string();
                        };
                        const auto decoration = native::chat_decoration(message);
                        chat.push(
                                message.at("text").get<std::string>(),
                                label("name"),
                                label("kind"),
                                epoch_ms() / 1000.,
                                std::clamp(message.value("ms", 0.), 0., 60000.) / 1000.,
                                decoration
                        );
                    } else if (type == "roomScoreboard" || type == "scoreboard")
                        room.display_contract(message);
                    else if (type == "avatarPicture")
                        hud.receive_avatar(message);
                    else if (type == "mapTier")
                        room.map_tier(message.at("map").get<std::string>(), message.value("tier", 0));
                    else if (type == "hudData")
                        hud.receive_data(message, heartbeat.generation, map_id, active_style, active_track);
                    else if (type == "recordBand")
                        hud.receive_record(message);
                    else if (type == "hudToast")
                        hud.receive_toast(message, double(SDL_GetTicksNS()) / 1e9);
                    else if (type == "chatSuggestions") {
                        if (message.value("request", uint64_t(0)) != chat_request
                            || message.value("input", std::string()) != chat.input)
                            continue;
                        chat.suggestions.clear();
                        if (chat.active && message.at("items").is_array())
                            for (const auto &value : message.at("items")) {
                                if (chat.suggestions.size() >= 8) break;
                                if (value.is_string())
                                    chat.suggestions.push_back(native::Chat::clean(value.get<std::string>(), 512));
                            }
                    } else if (type == "chatKeyLine")
                        chat.key_line = native::Chat::clean(message.at("text").get<std::string>(), 128);
                    else if (type == "chatAction") {
                        const auto action = message.at("action").get<std::string>();
                        if (native::surface_chat_action(action)) {
                            native::reply_surface_chat(
                                    renderer.get(),
                                    action,
                                    curr,
                                    input,
                                    chat,
                                    epoch_ms() / 1000.,
                                    !viewer.active && !room.spectator_target
                            );
                            if (action == "paintOptions") {
                                show_menu(true);
                                menu_script.open(
                                        menu.get(), menu_ready, "window.bunnyhopNativeMenu?.open?.('settings','paint')"
                                );
                            }
                        } else if (action == "scores")
                            show_scores = !show_scores;
                        else if (action == "triggerMenu") {
                            trigger_menu.toggle();
                            numbered_menus.opened(native::NumberedMenus::Menu::triggers);
                        } else if (action == "timescale") {
                            const native::TimescaleContext context{
                                    practice.mode,
                                    !room.id.empty(),
                                    map_id == native::TutorialRunner::map_id,
                                    !gauntlet_id.empty(),
                                    active_style == "segmented",
                                    native::style_speed(active_style)
                            };
                            const auto value = message.find("value");
                            const auto scale = value != message.end() && value->is_number()
                                                       ? std::optional(value->get<double>())
                                                       : std::nullopt;
                            const auto reply = active_style == "tas" && !viewer.active && !room.spectator_target
                                                       ? tas.clock.timescale(scale)
                                               : scale ? practice.timescale.set(*scale, context)
                                                       : practice.timescale.status(context);
                            chat.push(reply, "", "local", epoch_ms() / 1000.);
                            menu_state.reset();
                        } else if (action == "movementStat") {
                            preferences = native::patch_settings(
                                    preferences, native::movement_stat_patch(preferences, message)
                            );
                            json_writer.write(cache / "settings.json", preferences);
                            apply_preferences();
                        } else if (action == "ssjChat") {
                            preferences = native::patch_settings(preferences, native::ssj_chat_patch(message));
                            json_writer.write(cache / "settings.json", preferences);
                            apply_preferences();
                        } else if (action == "raceMenu" || action == "spectateMenu" || action == "lookMenu"
                                   || action == "copyStartMenu") {
                            // Opened from chat: the cursor stays out for the menu's rows (menu_cursor.hpp).
                            if (action == "copyStartMenu") {
                                numbered_menus.copy_start.show(room.display());
                                numbered_menus.opened(native::NumberedMenus::Menu::copy_start);
                            } else if (action == "raceMenu") {
                                race_picker.open(room.display(), zones);
                                numbered_menus.opened(native::NumberedMenus::Menu::race);
                                if (!race_picker.count) toast("No other players to race.");
                            } else if (action == "lookMenu" && !viewer.active) {
                                look_menu.toggle(map_id, preferences);
                                numbered_menus.opened(native::NumberedMenus::Menu::look);
                            } else if (action == "spectateMenu" && !free_cameras.picker.open())
                                act("spectatorMode");
                            if (menu_cursor.hold(
                                        numbered_menus.chat_menu_open(), captured && focused && !viewer.active
                                ))
                                native::show_menu_cursor(window.get(), true);
                        } else if (action == "freecam")
                            act("freecam");
                        else if (action == "lastLj")
                            hud.repeat_long_jump(chat, epoch_ms() / 1000.);
                        else if (action == "jumpStats") {
                            show_menu(true);
                            menu_script.open(
                                    menu.get(), menu_ready, "window.bunnyhopNativeMenu?.open?.('settings','hud')"
                            );
                        } else if (action == "showTriggers" || action == "showClips") {
                            const char *key = action == "showTriggers" ? "triggersVisible" : "clipsVisible";
                            const bool on = !preferences.at(key).get<bool>();
                            preferences[key] = on;
                            menu_state.settings_changed();
                            json_writer.write(cache / "settings.json", preferences);
                            apply_preferences();
                            hud.echo(
                                    std::string(action == "showTriggers" ? "Triggers" : "Player clips")
                                    + (on ? " shown" : " hidden")
                            );
                        } else if (action == "openRoom") {
                            show_menu(true);
                            menu->evaluate_js("window.bunnyhopNativeMenu?.open?.('room')");
                        } else if (core && !download.valid()) {
                            if ((action == "restart" || action == "restartBonus") && message.contains("track")) {
                                const auto track = message.at("track").get<uint32_t>();
                                bool found = false;
                                for (const auto &zone : zones)
                                    found |= zone.kind == 0 && zone.track == track;
                                if (!found) throw std::runtime_error("That track is unavailable");
                                if (!gauntlet_id.empty() && track)
                                    throw std::runtime_error("Gauntlets use the main track");
                                active_track = track;
                                room.restart_or_return(map_id, viewer.active, reset, request_map);
                            } else if (action == "weapon") {
                                const auto weapon = message.value("weapon", std::string());
                                if (weapon == "menu" || weapon == "guns") {
                                    gun_menu.show();
                                    numbered_menus.opened(native::NumberedMenus::Menu::guns);
                                } else {
                                    const unsigned id = message.value(
                                            "weaponId",
                                            weapon == "knife"   ? 1u
                                            : weapon == "glock" ? 2u
                                            : weapon == "usp"   ? 3u
                                                                : 0u
                                    );
                                    if (const auto reason = native::NativeWeaponMenu::refusal(id, weapon_context());
                                        !reason.empty())
                                        throw std::runtime_error(reason);
                                    if (!viewer.active && !room.spectator_target) {
                                        kept_weapons.cancel();
                                        input.pulse = (input.pulse & ~native::weapon_command_mask)
                                                      | (id << native::give_shift);
                                    }
                                }
                            } else if (action == "restart" || action == "restartBonus" || action == "setStart"
                                       || action == "clearStart")
                                act(action, false, true);
                            else
                                throw std::runtime_error("Unknown chat action");
                        }
                    } else if (type == "mapLoad") {
                        const auto action = message.at("action").get<std::string>();
                        if (action == "cancel") {
                            map_download.cancel();
                            map_preparation.cancel();
                            pending_replay.clear();
                            pending_action.clear();
                            pending_tutorial.clear();
                            pending_tutorial_demo = false;
                            error.clear();
                            if (core) reset();
                            if (backdrop && !core && backdrop->resume()) {
                                backdrop_shown.clear();
                                backdrop_failed.clear();
                                backdrop_cut = false;
                                backdrop_source.clear();
                            }
                        } else if (action == "retry") {
                            if (last_requested_map.empty()) throw std::runtime_error("No map to retry");
                            request_map(last_requested_map);
                        } else
                            throw std::runtime_error("Invalid loading action");
                    } else if (type == "leaveMap")
                        leave_map();
                    else if (type == "practiceFromReplay") {
                        try {
                            if (!core || !viewer.active || download.valid())
                                throw std::runtime_error("Open a replay before continuing as practice.");
                            if (!room.map_after_replay(map_id, viewer.active).empty())
                                throw std::runtime_error("That replay is for another map than the room's.");
                            const auto tick = message.contains("tick")
                                                      ? std::optional<uint32_t>(message.at("tick").get<uint32_t>())
                                                      : std::nullopt;
                            const auto takeover = native::ReplayTakeover::take(
                                    core.get(),
                                    viewer.session.info,
                                    zones,
                                    selected_style,
                                    !gauntlet_id.empty(),
                                    tick,
                                    map_id
                            );
                            takeover.resume(practice, input_timeline, input, held_codes);
                            curr = prev = takeover.snapshot.player;
                            active_style = takeover.style;
                            apply_sensitivity();
                            active_track = takeover.track;
                            viewer.active = false;
                            viewer.id.clear();
                            viewer.controls = {};
                            recorder.input.stop();
                            recorder.clear(true);
                            run_event(heartbeat.invalidate());
                            renderer->reset_presentation();
                            scope.reset();
                            audio.reset();
                            reset_feedback(false, false, true);
                            reset_input_timing();
                            score_notice = "Practice from replay. Press R for a real run.";
                            menu->evaluate_js(
                                    "window.bunnyhopNativeMenu?.onPracticeFromReplayResult?.("
                                    + native::practice_from_replay_reply(true).dump() + ")"
                            );
                            show_menu(false);
                        } catch (const std::exception &failure) {
                            menu->evaluate_js(
                                    "window.bunnyhopNativeMenu?.onPracticeFromReplayResult?.("
                                    + native::practice_from_replay_reply(false, failure.what()).dump() + ")"
                            );
                            toast(failure.what());
                        }
                    } else if (type == "submitSegmented") {
                        // !submitseg: the last practice finish, when it was actual segments, as a Segmented run.
                        if (auto offer = practice_segmented.take()) {
                            const auto id = native::data_location::utf8(
                                    native::data_location::from_utf8(offer->path).filename()
                            );
                            replay_library.archive(id, offer->summary, false);
                            refresh_replays();
                            const auto event = native::PracticeSegmented::event(
                                    *offer,
                                    identity.value("build", std::string("bunnyhop-native/local")),
                                    identity.value("wasm", std::string())
                            );
                            menu->evaluate_js("window.bunnyhopNativeMenu?.onRunEvent?.(" + event.dump() + ")");
                            toast(std::string(native::PracticeSegmented::sending_line));
                        } else {
                            toast(std::string(native::PracticeSegmented::nothing_line), 5000);
                        }
                    } else if (type == "practice")
                        practice_action(
                                message.at("action").get<std::string>(),
                                false,
                                message.contains("value") ? std::optional<bool>(message.at("value").get<bool>())
                                                          : std::nullopt,
                                native::stage_target(message)
                        );
                    else if (type == "music") {
                        const auto action = message.at("action").get<std::string>();
                        if (action != "previous" && action != "toggle" && action != "next")
                            throw std::runtime_error("Invalid music action");
                        audio.music_control(action);
                    } else if (type == "announce") {
                        const auto event = message.at("event").get<std::string>(),
                                   id = message.value("id", std::string()),
                                   preview = message.value("preview", std::string());
                        if (!native::announcer_event(event) || id.size() > 256
                            || (!preview.empty() && !native::announcer_line(preview)))
                            throw std::runtime_error("Invalid announcer request");
                        audio.announce(event, id, message.value("remote", false), preview);
                    } else if (type == "audioCue") {
                        const auto id = message.at("id").get<std::string>();
                        const double gain = message.value("gain", 1.), rate = message.value("rate", 1.);
                        if (id.empty() || id.size() > 64
                            || id.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789_") != std::string::npos
                            || !std::isfinite(gain) || gain < 0 || gain > 1 || !std::isfinite(rate) || rate < .25
                            || rate > 4)
                            throw std::runtime_error("Invalid interface sound");
                        // Settings' previews of the key and perfect jump sounds, at their own volumes.
                        if (id.starts_with("key_") || id.starts_with("perfect_"))
                            audio.play_feedback(id, rate);
                        else
                            audio.play(id, float(gain), rate);
                    } else if (type == "gauntlet") {
                        gauntlet_action(message);
                    } else if (type == "daily") {
                        const auto line = message.find("line");
                        daily_line = line != message.end() && line->is_string() ? line->get<std::string>() : "";
                    } else if (type == "restart" && core && !download.valid()) {
                        // Back to the room's map, the menu stays up while it loads, as for any map.
                        if (!room.restart_or_return(map_id, viewer.active, reset, request_map)) show_menu(false);
                    } else if (type == "restart") {
                        std::cerr << "Restart ignored: " << (core ? "a map is loading" : "no map is up") << '\n';
                    } else if (type == "consoleAction") {
                        const auto action = message.at("action").get<std::string>();
                        const bool down = message.at("down").get<bool>();
                        if (native::movement_bit(action)) {
                            auto &count = console_holds[action];
                            if (down)
                                ++count;
                            else if (count)
                                --count;
                            if (!count) console_holds.erase(action);
                            refresh_command_holds();
                        } else if (action == "inspect") {
                            if (down) act(action, false, true);
                            if (renderer) renderer->inspect_held(down);
                            if (core) bh_record_inspect(core.get(), down ? 3 : 4);
                        } else if (down) {
                            act(action, false, true);
                        }
                    } else if (type == "selectMap") {
                        const auto style = message.value("style", selected_style);
                        if (!native::styles.contains(style)) throw std::runtime_error("Unknown style");
                        if (!gauntlet_id.empty()
                            && (style != "autohop" || message.value("track", 0u) != 0
                                || (!gauntlet_map.empty() && message.at("id").get<std::string>() != gauntlet_map)))
                            throw std::runtime_error("Gauntlets are Normal style on the main track.");
                        tutorial_runner.stopped = false;
                        selected_style = style;
                        // The Daily plays in the day's style without making it the saved one (ui/main.ts playDaily).
                        if (gauntlet_id.empty() && message.value("remember", true)) remember_style();
                        active_track = message.value("track", 0u);
                        if (active_track > 64) throw std::runtime_error("Invalid track");
                        pending_replay.clear();
                        pending_action.clear();
                        pending_tutorial.clear();
                        pending_tutorial_demo = false;
                        request_map(message.at("id").get<std::string>());
                    } else if (type == "style") {
                        if (!gauntlet_id.empty())
                            throw std::runtime_error("Gauntlets are Normal style on the main track.");
                        if (download.valid()) throw std::runtime_error("A map is loading");
                        const auto id = message.at("id").get<std::string>();
                        if (!native::styles.contains(id)) throw std::runtime_error("Unknown style");
                        selected_style = id;
                        // A Daily room plays the day's style without making it the saved one (ui/main.ts
                        // playDailyRoom).
                        if (message.value("remember", true)) remember_style();
                        active_track = 0;
                        room.restart_or_return(map_id, viewer.active, reset, request_map);
                    } else if (type == "settings") {
                        save_window();
                        auto changed = native::patch_settings(preferences, message.at("patch"));
                        if (!window_modes.choose(changed)) throw std::runtime_error(window_controller.error());
                        // A new exclusive mode is shown now and saved once the player keeps it.
                        const bool trying = display_tryout.start(
                                preferences, changed, window_modes, menu.get(), window.get(), SDL_GetTicksNS()
                        );
                        if (!display_tryout.error().empty()) toast(display_tryout.error(), 5000);
                        if (!trying) json_writer.write(cache / "settings.json", changed);
                        preferences = std::move(changed);
                        input_timeline.settings_changed(input, held_codes);
                        console_holds.clear();
                        active_command_binds.clear();
                        console_binds.release_all();
                        input_timeline.set_command_held(0);
                        apply_preferences();
                        error.clear();
                    } else if (type == "window") {
                        const auto action = message.at("action").get<std::string>();
                        bool ok = false;
                        if (action == "center") {
                            ok = window_controller.center();
                        } else if (action == "minimize") {
                            ok = window_controller.minimize();
                        } else if (action == "maximize") {
                            ok = window_controller.maximize();
                        } else if (action == "toggleFullscreen") {
                            save_window();
                            auto changed = window_modes.toggle(preferences);
                            ok = changed.has_value();
                            if (ok) {
                                preferences = std::move(*changed);
                                menu_state.settings_changed();
                                json_writer.write(cache / "settings.json", preferences);
                            }
                        } else {
                            throw std::runtime_error("Unknown window action");
                        }
                        if (!ok) throw std::runtime_error(window_controller.error());
                        window_dirty = true;
                        window_save_due = Clock::now() + std::chrono::milliseconds(500);
                    } else if (type == "hudPreset") {
                        const auto id = message.at("id").get<std::string>();
                        if (std::find(native::hud_preset_ids.begin(), native::hud_preset_ids.end(), id)
                            == native::hud_preset_ids.end())
                            throw std::runtime_error("Unknown HUD preset");
                        preferences = native::patch_settings(preferences, native::hud_preset(id, preferences), false);
                        json_writer.write(cache / "settings.json", preferences);
                        apply_preferences();
                    } else if (type == "hudEditor") {
                        // Settings → HUD → Edit layout: the editor works over the game, so the menu closes.
                        if (!core) {
                            toast("Load a map to edit the HUD layout");
                        } else {
                            show_menu(false);
                            hud_editor.open(preferences);
                            capture(false);
                        }
                    } else if (type == "file")
                        menu_files.handle(window.get(), message);
                    else if (type == "pendingUpload")
                        pending_uploads.handle(message);
                    else if (type == "sky")
                        sky_library.message(message);
                    else if (type == "hudTheme")
                        hud.set_theme(native::parse_hud_theme(message.at("theme")));
                    else if (type == "copyStart") {
                        const auto id = message.at("id").get<uint64_t>();
                        try {
                            if (!core || download.valid()) throw std::runtime_error("Load a map first.");
                            if (tutorial_runner.lesson && tutorial_runner.lesson->is_active())
                                throw std::runtime_error("Start points are unavailable in tutorial lessons");
                            copy_starts.request(
                                    message, map_id, selected_style, game.map_path, game.content_root, cache, zones
                            );
                        } catch (const std::exception &failure) {
                            menu->evaluate_js(native::copy_start_script(id, failure.what(), false));
                        }
                    } else if (type == "replays")
                        refresh_replays();
                    else if ((type == "paint" || type == "measure") && renderer) {
                        score_notice =
                                renderer->tool_message(message, curr, input, !viewer.active && !room.spectator_target);
                    } else if (type == "replayCompare" && viewer.active) {
                        replay_compare_import.message(
                                replay_compare,
                                core.get(),
                                cache / "replays",
                                message,
                                viewer.session.info,
                                viewer.id,
                                native::decode_base64
                        );
                    } else if (type == "ghost") {
                        ghosts.toggle(message);
                        if (renderer) renderer->ghost_enabled(0, ghosts.enabled);
                    } else if (type == "raceGhost") {
                        if (core && renderer && !viewer.active && !tutorial_runner.demo
                            && race_ghost_imports.accepts(message, ghosts, map_id, active_style, active_track)) {
                            message["replace"] = true;
                            race_ghost_imports.request(
                                    message, game.map_path, game.content_root, cache / "replays", native::decode_base64
                            );
                        }
                    } else if (type == "ghostControl") {
                        if (message.at("action") == "clear") {
                            for (unsigned slot = 0; slot < ghosts.slots.size(); ++slot)
                                race_ghost_imports.cancel(slot);
                        } else {
                            race_ghost_imports.cancel(message.value("slot", 0u));
                        }
                        if (ghosts.control(core.get(), message)) hud.extras.ghost(ghosts.info);
                        if (renderer) native::sync_ghost_visibility(*renderer, ghosts.slots);
                        if (renderer) renderer->reset_presentation();
                        scope.reset();
                    } else if (type == "replay") {
                        const auto path = native::replay_file(cache / "replays", message.at("id").get<std::string>());
                        const auto action = message.at("action").get<std::string>();
                        if (action == "play" || action == "ghost") {
                            ghosts.request_source(message);
                            request_replay(
                                    path, action, message.value("ghostSlot", 0u), message.value("fullRecording", false)
                            );
                        } else if (action == "screenshot") {
                            const auto screenshot = run_vault.screenshot(native::data_location::utf8(path.filename()));
                            if (!screenshot) throw std::runtime_error("This local run has no saved screenshot");
                            if (!SDL_OpenURL(native::RunVault::file_uri(*screenshot).c_str()))
                                throw std::runtime_error(SDL_GetError());
                        } else if (action == "export") {
                            const char *folder = SDL_GetUserFolder(SDL_FOLDER_DOWNLOADS);
                            if (!folder) throw std::runtime_error("Downloads folder unavailable");
                            const auto dest = native::data_location::from_utf8(folder) / path.filename();
                            std::filesystem::copy_file(path, dest, std::filesystem::copy_options::none);
                            score_notice = "Replay exported to Downloads";
                        } else if (action == "delete") {
                            std::filesystem::create_directories(cache / "replays" / "trash");
                            auto dest = cache / "replays" / "trash" / path.filename();
                            if (std::filesystem::exists(dest))
                                throw std::runtime_error("Replay already exists in local trash");
                            std::filesystem::rename(path, dest);
                            try {
                                replay_library.trash(native::data_location::utf8(path.filename()));
                            } catch (const std::exception &e) {
                                std::cerr << "Vault trash: " << e.what() << '\n';
                            }
                            refresh_replays();
                        } else
                            throw std::runtime_error("Unknown replay action");
                    } else if (type == "replayData" && message.value("action", std::string()) == "compare"
                               && viewer.active) {
                        auto request = message;
                        request["action"] = "set";
                        request["kind"] = message.value("source", std::string("custom"));
                        replay_compare_import.message(
                                replay_compare,
                                core.get(),
                                cache / "replays",
                                request,
                                viewer.session.info,
                                viewer.id,
                                native::decode_base64
                        );
                    } else if (type == "replayData") {
                        const auto bytes = native::decode_base64(message.at("replayBase64").get<std::string>());
                        char sha[65]{};
                        bh_sha256(bytes.data(), bytes.size(), sha);
                        const auto path = cache / "replays" / (std::string("import-") + sha + ".bhr");
                        if (!std::filesystem::exists(path)) {
                            std::ofstream out(path, std::ios::binary);
                            out.write(reinterpret_cast<const char *>(bytes.data()), bytes.size());
                            if (!out) throw std::runtime_error("Cannot save imported replay");
                        }
                        const auto action = message.at("action").get<std::string>();
                        if (action != "play" && action != "ghost")
                            throw std::runtime_error("Invalid replay import action");
                        ghosts.request_source(message);
                        request_replay(
                                path, action, message.value("ghostSlot", 0u), message.value("fullRecording", false)
                        );
                        refresh_replays();
                    } else if (type == "tutorial") {
                        const auto action = message.at("action").get<std::string>();
                        if (action == "stop") {
                            tutorial_runner.stopped = true;
                            pending_tutorial.clear();
                            if (tutorial_runner.lesson) tutorial_runner.lesson->stop();
                            if (tutorial_runner.demo && ghosts.handle) {
                                bh_ghost_free(core.get(), ghosts.handle);
                                ghosts.handle = 0;
                                ghosts.enabled = false;
                            }
                            tutorial_runner.demo = false;
                            score_notice.clear();
                            show_menu(true);
                        } else if (action == "start" || action == "demo") {
                            const auto lesson = message.at("lesson").get<std::string>();
                            if (lesson != "jump" && lesson != "strafe" && lesson != "speed" && lesson != "final")
                                throw std::runtime_error("Unknown tutorial lesson");
                            if (map_id == native::TutorialRunner::map_id && core && tutorial_runner.lesson)
                                start_tutorial(lesson, action == "demo");
                            else {
                                tutorial_runner.stopped = false;
                                pending_tutorial = lesson;
                                pending_tutorial_demo = action == "demo";
                                selected_style = "autohop";
                                active_track = 0;
                                request_map(native::TutorialRunner::map_id);
                            }
                        } else
                            throw std::runtime_error("Unknown tutorial action");
                    } else if (type == "videoExport") {
                        video.message(message, cache / "replays");
                    } else if (type == "replayControl" && viewer.active) {
                        const auto action = message.at("action").get<std::string>();
                        if (action == "camera") {
                            if (!viewer.camera.set_mode(message.at("camera").get<std::string>()))
                                throw std::runtime_error("Invalid replay camera");
                            camera_controls.set_angles(viewer.camera.pitch, viewer.camera.yaw);
                            camera_controls.clear();
                            if (viewer.camera.mode == "auto") {
                                video.prepare_viewer_camera();
                            }
                        } else if (action == "runnerView") {
                            viewer.runner_view = native::read_runner_view(message.value("view", nlohmann::json()));
                        } else if (action == "pause")
                            viewer.paused = message.value("paused", !viewer.paused);
                        else if (action == "speed") {
                            const double value = message.at("speed").get<double>();
                            if (!std::isfinite(value) || value < .1 || value > 4)
                                throw std::runtime_error("Replay speed must be 0.1–4");
                            viewer.speed = value;
                        } else if (action == "fullRecording") {
                            viewer.session.set_full_recording(message.at("value").get<bool>());
                            viewer.controls.first_tick = viewer.session.range.from;
                            viewer.controls.pending = viewer.session.range.clamp(curr.tick);
                        } else if (action == "seek") {
                            const auto tick = message.at("tick").get<uint32_t>();
                            if (tick < viewer.session.range.from || tick > viewer.session.range.to)
                                throw std::runtime_error("Replay tick outside playback range");
                            viewer.controls.pending = tick;
                        } else if (action == "loop")
                            viewer.set_loop(message.at("value"));
                        else if (action == "weapon")
                            viewer.toggle_weapon();
                        else if (action == "hud")
                            viewer.hud = message.value("value", !viewer.hud);
                        else if (action == "viewer")
                            viewer.viewer_ui(message);
                        else if (action == "stop")
                            room.restart_or_return(map_id, viewer.active, reset, request_map);
                    } else if (type == "sensitivity") {
                        preferences = native::patch_settings(preferences, {{"sensitivity", message.at("value")}});
                        menu_state.settings_changed();
                        json_writer.write(cache / "settings.json", preferences);
                        apply_preferences();
                    } else if (type == "playerName")
                        replay_player = native::replay_player_name(message.value("name", std::string()));
                    else if (type == "cosmetics") {
                        player_glow = native_render::parse_glow(message.value("playerGlow", nlohmann::json(nullptr)));
                        outfit = message.value("outfit", std::string());
                        packed_loadout = message.value("packedLoadout", std::string());
                        charm_loadout = message.value("charmLoadout", std::string());
                        if (outfit.size() > 64 || packed_loadout.size() > 200 || charm_loadout.size() > 200)
                            throw std::runtime_error("Invalid cosmetic selection");
                        held_knife.update(
                                packed_loadout,
                                message.value("knifePool", nlohmann::json(nullptr)),
                                message.value("knifePick", -1L)
                        );
                        ghost_cosmetic = message.value("ghostId", ghost_cosmetic);
                        trail_cosmetic = message.value("trailId", trail_cosmetic);
                        shape_cosmetic = message.value("shapeId", shape_cosmetic);
                        if (ghost_cosmetic.size() > 64 || trail_cosmetic.size() > 64 || shape_cosmetic.size() > 64)
                            throw std::runtime_error("Invalid ghost cosmetic");
                        if (renderer) {
                            renderer->set_player_glow(player_glow);
                            renderer->set_cosmetics(outfit, held_knife.loadout(), charm_loadout);
                            renderer->set_ghost_cosmetics(ghost_cosmetic, trail_cosmetic, shape_cosmetic);
                        }
                    } else if (type == "roomEvent") {
                        apply_room_event(message);
                    } else if (type == "voiceDown" || type == "voicePeople") {
                        room_bridge.voice_message(message);
                    } else if (type == "roomSnapshot") {
                        const double now = std::chrono::duration<double>(Clock::now().time_since_epoch()).count();
                        room.snapshot(message, now);
                        refresh_room_display(now);
                    } else if (type == "openAuth")
                        menu->open_auth(message.at("url").get<std::string>());
                    else if (type == "update") {
                        BhRunState timing{};
                        if (core) bh_run_state(core.get(), &timing);
                        const bool exporting = video.exporting() || video.preparing();
                        const auto reply = updater.handle(
                                message, {timing.status, timing.in_start != 0, heartbeat.generation, exporting}
                        );
                        if (!reply.notice.empty()) toast(reply.notice);
                        if (reply.quit) {
                            update_plan = updater.plan();
                            running = false;
                        }
                    } else if (type == "dataFolder") {
                        // The host only ever moves to a folder it validated from its own
                        // picker (data_choice); the menu never supplies a path.
                        const auto action = message.value("action", std::string());
                        auto save_location = [&] {
                            try {
                                data_location::write(default_root, location);
                                return true;
                            } catch (const std::exception &e) {
                                data_notice = e.what();
                                return false;
                            }
                        };
                        if (action == "pick") {
                            bool start = false;
                            {
                                std::lock_guard lock(data_picker.m);
                                if (!data_picker.open) {
                                    data_picker.open = true;
                                    data_picker.done = false;
                                    data_picker.result.reset();
                                    data_picker.error.clear();
                                    start = true;
                                }
                            }
                            if (start) {
                                data_notice.clear();
                                const auto from = data_location::utf8(cache);
                                SDL_ShowOpenFolderDialog(
                                        &data_folder_picked, &data_picker, window.get(), from.c_str(), false
                                );
                            }
                        } else if (action == "useDefault") {
                            data_notice.clear();
                            data_choice = data_location::choose(default_root, cache, default_root);
                        } else if (action == "cancelChoice")
                            data_choice.reset();
                        else if (action == "move") {
                            const bool now = message.value("when", std::string()) == "now";
                            if (data_unavailable)
                                data_notice =
                                        "Reconnect the drive with your data folder first, or use the default folder.";
                            else if (!data_choice || !data_choice->problem.empty())
                                data_notice = "Pick a folder first.";
                            else {
                                location.pending = data_choice->target;
                                if (save_location()) {
                                    const auto where = data_location::utf8(data_choice->target);
                                    data_choice.reset();
                                    if (now) {
                                        relaunch_requested = true;
                                        running = false;
                                    } else {
                                        data_notice = "Your game data will move to " + where
                                                      + " the next time the game starts.";
                                        toast(data_notice, 5000);
                                    }
                                } else
                                    location.pending.reset();
                            }
                        } else if (action == "cancelPending") {
                            location.pending.reset();
                            if (save_location()) data_notice = "Data move cancelled.";
                        } else if (action == "forget" && data_unavailable) {
                            location = {default_root, std::nullopt};
                            if (save_location()) {
                                data_unavailable = false;
                                data_notice = "Using the default folder from now on.";
                            }
                        } else if (action == "reveal")
                            SDL_OpenURL(data_location::file_url(cache).c_str());
                        else if (action == "revealLogs") {
                            std::error_code folder_error;
                            std::filesystem::create_directories(native::log::folder(cache), folder_error);
                            SDL_OpenURL(data_location::file_url(native::log::folder(cache)).c_str());
                        }
                        last_data_state.clear();
                    } else if (type == "openExternal")
                        native::open_external(message.at("url").get<std::string>());
                    else if (type == "auth")
                        menu->evaluate_js("window.bunnyhopNativeMenu?.onAuth(" + message.dump() + ")");
                    else if (type == "menuError") {
                        error = message.value("error", std::string("Menu failed"));
                        std::cerr << "Menu: " << error << '\n';
                    } else if (type == "menuReloading") {
                        std::cerr << "Menu page lost; loading it again\n";
                        menu_ready = false;
                        if (!room.id.empty()) {
                            menu_handover.room = room.id;
                            apply_room_event(
                                    {{"id", room.id},
                                     {"generation", room.generation},
                                     {"event", {{"t", "nativeLeave"}}}}
                            );
                        }
                    } else if (type == "menuLog") {
                        std::cerr << "Menu: " << message.value("text", std::string()) << '\n';
                    } else if (type == "worldRecord") {
                        if (message.value("generation", uint64_t(-1)) != heartbeat.generation
                            || message.value("map", std::string()) != map_id
                            || message.value("style", std::string()) != active_style
                            || message.value("track", ~0u) != active_track)
                            continue;
                        known_world_record.reset();
                        world_record_generation = heartbeat.generation;
                        if ((message.contains("seconds") && !message["seconds"].is_null())
                            || (message.contains("timeMs") && !message["timeMs"].is_null())) {
                            const auto ms = native::score_ms(message, "seconds");
                            if (ms <= 0 || ms > native::max_score_ms) {
                                throw std::runtime_error("Invalid world record time");
                            }
                            known_world_record = native::score_seconds(ms);
                            hud.extras.show_world_record(*known_world_record);
                        }
                    } else if (type == "hudLeaderboard") {
                        if (message.value("generation", ~uint64_t(0)) != heartbeat.generation
                            || message.value("map", std::string()) != map_id
                            || message.value("style", std::string()) != active_style
                            || message.value("track", ~0u) != active_track)
                            continue;
                        hud.extras.leaderboard(message.value("place", 0u), message.value("topPercent", 0.));
                    } else if (native::FinishCard::owns(type)) {
                        finish_card.receive(hud, type, message, double(SDL_GetTicksNS()) / 1e9);
                    } else if (type == "runService") {
                        updater.service_status(
                                message.value("generation", uint64_t(-1)), message.value("status", std::string())
                        );
                        // Logged whichever run it is about: this line is what a "my run isn't showing" report has.
                        std::cout << "Score service: " << message.dump() << '\n';
                        const double seconds = double(SDL_GetTicksNS()) / 1e9;
                        hud.result.service(message, seconds);
                        if (message.value("generation", uint64_t(-1)) != heartbeat.generation) {
                            if (const auto line = native::earlier_run_toast(hud.result, message, seconds))
                                toast(*line, 8000);
                            continue;
                        }
                        if (message.value("status", std::string()) == "verified" && message.contains("rank"))
                            hud.extras.leaderboard(message.value("rank", 0u), message.value("topPercent", 0.));
                        if (message.value("status", std::string()) == "verified" && !practice.active
                            && !turn_admission.local_only) {
                            const auto id = message.value("id", std::string());
                            const auto event = message.value("announcer", std::string());
                            if (!id.empty() && (event == "pb" || event == "wr")) {
                                audio.verified_finish(event, id);
                            }
                        }
                        if (!practice.active && !turn_admission.local_only)
                            score_notice = message.value("message", std::string());
                    } else if (type == "quit")
                        running = false;
                    else if (type == "smoke" && !opt.menu_smoke.empty()) {
                        menu_smoke.receive(message);
                    } else if (type == "menuSnapshot" && menu_smoke.snapshot_pending) {
                        menu_smoke.snapshot(message);
                    }
                } catch (const std::exception &e) {
                    error = e.what();
                    std::cerr << "Menu: " << error << '\n';
                    chat.push(error, "", "error", epoch_ms() / 1000.);
                    toast(error);
                }
            }
        frame_diagnostics.mark(native::FrameDiagnostics::kMenu, SDL_GetTicksNS());
        if (auto update = replay_library.take()) {
            if (update->replays) {
                replay_list = std::move(*update->replays);
                hud.context(replay_list, map_id, active_style, active_track);
                menu_state.replays_changed();
            }
            for (const auto &capture : update->captures) {
                if (capture.matches(map_id, recorder.path))
                    recorder.pending_capture = std::pair{capture.id, capture.map};
            }
            for (const auto &failure : update->errors) {
                std::cerr << "Replay library: " << failure << '\n';
                toast(failure);
            }
        }
        prefetch.poll();
        if (prefetch.valid() && prefetch.wait_for(std::chrono::seconds(0)) == std::future_status::ready) {
            try {
                if (prefetch.get()) prefetch_done = prefetch_active;
            } catch (const std::exception &e) {
                std::cerr << "Map prefetch: " << e.what() << '\n';
            }
            prefetch_active.clear();
            prefetch_map.clear();
            prefetch_sha.clear();
        }
        if (!prefetch.valid() && !prefetch_map.empty() && !download.valid() && viewer.active) {
            const auto id = prefetch_map;
            prefetch_active = id + ":" + prefetch_sha;
            prefetch.start([&, id, sha = prefetch_sha](const std::atomic_bool &cancel) {
                const auto lock = lock_cache(cancel);
                return native::prefetch_map(id, sha, cache, cancel);
            });
        }
        download.poll();
        if (!map_preparing && map_download.settled(Clock::now())) {
            map_preparing = true;
            map_preparation.start(map_download.take(), settings, gl, assets);
            if (map_preparation.download.map) map_download.note_preparing();
            nlohmann::json update;
            {
                std::lock_guard lock(progress_mutex);
                loading = "Preparing map, models and native renderer…";
                load_progress["stage"] = "renderer";
                load_progress["message"] = loading;
                update = {{"loading", loading}, {"loadProgress", load_progress}, {"error", ""}};
            }
            if (menu && menu_ready) menu->evaluate_js(menu_state.publish_now(update));
        } else if (map_preparing && map_preparation.poll(gl, assets, !captured)) {
            map_preparing = false;
            try {
                auto &result = map_preparation.download;
                if (result.map && result.error.empty())
                    load_map(
                            native::data_location::utf8(result.map->bsp),
                            native::data_location::utf8(result.map->content_root),
                            result.map->id,
                            result.map->detail
                    );
                else
                    error = result.error;
            } catch (const std::exception &e) {
                error = e.what();
            }
            map_preparation.cancel();
            if (!error.empty()) {
                pending_replay.clear();
                pending_action.clear();
                pending_tutorial.clear();
                pending_tutorial_demo = false;
                const auto failure = error;
                if (core) reset();
                error = failure;
                map_download.note_failed(error);
                toast(error);
                if (!menu || opt.frames) throw std::runtime_error(error);
                // Back on the home screen: restart the tour this download interrupted.
                if (backdrop && !core && backdrop->resume()) {
                    backdrop_shown.clear();
                    backdrop_failed.clear();
                    backdrop_cut = false;
                    backdrop_source.clear();
                }
            } else
                map_download.note_loaded();
            // The menu starts play once it hears of the map, so it hears now and not up to 200 ms later.
            ui_time = {};
            {
                std::lock_guard lock(progress_mutex);
                loading.clear();
                if (error.empty())
                    load_progress = nullptr;
                else if (load_progress.is_object()) {
                    load_progress["stage"] = "error";
                    load_progress["message"] = error;
                }
            }
            if (tutorial_runner.lesson && !tutorial_runner.stopped && error.empty() && pending_replay.empty()) {
                const auto lesson = pending_tutorial.empty() ? "jump" : pending_tutorial;
                try {
                    start_tutorial(lesson, pending_tutorial_demo);
                } catch (const std::exception &e) {
                    error = e.what();
                }
                pending_tutorial.clear();
                pending_tutorial_demo = false;
            }
            if (!pending_replay.empty() && error.empty()) {
                const auto path = data_location::from_utf8(pending_replay);
                const auto action = pending_action;
                pending_replay.clear();
                try {
                    ghosts.resume_request();
                    open_replay(path, action, pending_ghost_slot, pending_full_recording);
                } catch (const std::exception &failure) {
                    error = failure.what();
                }
            }
            if (!menu && core && !opt.hidden) capture(true);
        }
        if (!running) break;
        if (const auto copied = copy_starts.take(map_id, selected_style); copied && menu && menu_ready) {
            if (!copied->start)
                menu->evaluate_js(native::copy_start_script(copied->id, copied->error, false));
            else if (!copied->start->save(start_points, map_id, zones))
                menu->evaluate_js(
                        native::copy_start_script(
                                copied->id, "That run's start isn't a spot a restart can use any more.", false
                        )
                );
            else {
                const auto &start = *copied->start;
                json_writer.write(cache / "start-points.json", start_points.points);
                BhRunState timing{};
                if (core) bh_run_state(core.get(), &timing);
                const bool go = core && start.restart_now(timing.status, !gauntlet_id.empty(), active_track);
                if (go) {
                    active_track = start.track;
                    reset();
                }
                menu->evaluate_js(
                        native::copy_start_script(
                                copied->id, native::copied_start_message(copied->who, start.track, go), true
                        )
                );
            }
        }
        replay_timeline.poll(menu.get(), menu_ready, viewer.id, viewer.active);
        replay_compare_import.poll(replay_compare, viewer.id, viewer.active, chat, epoch_ms() / 1000.);
        if (race_ghost_imports.poll(
                    ghosts, core.get(), renderer.get(), active_track, active_style, chat, epoch_ms() / 1000.
            ))
            hud.extras.ghost(ghosts.info);
        if (menu && menu_ready) {
            if (const auto state = menu_gamepad.sample(menu->visible() && focused))
                menu->evaluate_js("window.bunnyhopNativeMenu?.onGamepad?.(" + state->dump() + ")");
            if (loadout_preview) {
                if (!menu->visible()) loadout_preview->cancel_all();
                for (const auto &reply : loadout_preview->take_replies())
                    menu->evaluate_js(reply);
            }
            if (menu->visible()) avatar_service.frame();
            for (const auto &reply : avatar_service.take_replies())
                menu->evaluate_js(reply);
        }
        const auto now = Clock::now();
        const uint64_t now_ns = SDL_GetTicksNS();
        const bool leave_held = input_timeline.binds().held_action("mainMenu", held_codes);
        const auto leave_result = leave_hold.frame(epoch_ms(), leave_held, !captured || viewer.active);
        if (leave_result == native::LeaveHold::Result::leave)
            leave_map();
        else if (leave_result == native::LeaveHold::Result::tap)
            toast("Hold Main menu key to leave");
        const auto spectator = core && room.map == map_id ? room.spectator_target : std::optional<unsigned>();
        room_bridge.publish_practice(practice.active || practice.noclip, practice.timescale.value());
        room_bridge.update_presence(
                now, map_id, active_style, viewer.active, captured, menu && menu->visible(), tutorial_practice()
        );
        {
            const bool lesson = tutorial_runner.lesson && tutorial_runner.lesson->is_active();
            const native::FreecamPlace place{core != nullptr, lesson || tutorial_practice(), viewer.active};
            free_cameras.follow(observed_spectator, spectator, place, free_look_input);
        }
        if (spectator != observed_spectator) {
            native::announce_watching(chat, room, observed_spectator, spectator, input_timeline.binds(), epoch_ms());
            hud.clear_speed_graph();
            watched_hud.restart(hud, feedback, room.watched_feed);
            if (spectator) {
                bh_record_end(core.get());
                recorder.clear(true);
                run_event(heartbeat.invalidate(native::RunHeartbeat::Reset::start));
                audio.reset();
                input_scheduler.reset(SDL_GetTicksNS());
                input.clear();
                renderer->reset_presentation();
                scope.reset();
                show_menu(false);
            } else if (observed_spectator && core && !viewer.active)
                reset();
            observed_spectator = spectator;
        }
        if (const auto ready = restart_guard.frame(
                    epoch_ms(), held_action(restart_guard.action), !captured || chat.active || viewer.active
            ))
            act(*ready, false, true);
        if (const auto tapped = restart_guard.take_tap())
            if (const auto *guarded = native::guarded_key(*tapped))
                toast(native::hold_hint(*guarded, input_timeline.binds().codes(*tapped)), 2500);
        video.step(captured && !viewer.active);
        viewer.ui_shown = viewer.active && viewer.ui_open && menu && menu->visible();
        viewer.wrap_loop(curr.tick);
        if (!video.preparing()) {
            if (const auto seek = viewer.controls.take(); seek && viewer.active) {
                const auto tick = viewer.session.range.clamp(*seek);
                viewer.seeker.start(tick, native::replay_preroll_start(tick, viewer.session.range.tick_interval));
            }
            if (const auto seek = viewer.active ? viewer.seeker.advance(core.get()) : std::nullopt) try {
                    seek_playback(*seek);
                } catch (const std::exception &e) {
                    error = e.what();
                    viewer.paused = true;
                }
        }
        if (room_modes.room_race_tick(epoch_ms())) audio.play("countdown_tick");
        const bool simulation_active =
                !video.preparing() && core && !spectator && !room_modes.frozen() && !download.valid()
                && ((focused && (captured || (viewer.active && (!menu || !menu->visible() || viewer.ui_shown))))
                    || opt.frames)
                && (!viewer.active || (!viewer.paused && !viewer.controls.dragging && !viewer.seeker.seeking()));
        native::dispatch_console_pulses(console_binds, menu.get(), act, renderer.get(), core.get());
        if (!simulation_active && console_binds.waiting()) {
            console_binds.advance();
            native::dispatch_console_pulses(console_binds, menu.get(), act, renderer.get(), core.get());
            refresh_command_holds();
        }
        if (heartbeat.start && !simulation_active) heartbeat.paused = true;
        const double frame_seconds = input_clock.elapsed(now);
        const bool activity_active = core && !download.valid() && focused && captured && !viewer.active && !spectator
                                     && !opt.frames && opt.runtime_smoke.empty();
        activity.frame(
                map_id, frame_seconds, std::chrono::duration<double>(now.time_since_epoch()).count(), activity_active
        );
        if (!opt.frames && opt.runtime_smoke.empty()) {
            run_history.persist(json_writer, cache, activity, double(SDL_GetTicksNS()) / run_second_ns);
        }
        ++input_frame;
        input_frame_ms = frame_seconds * 1000;
        const double step_dt = viewer.active ? viewer.session.range.tick_interval : dt;
        const uint64_t tick_ns = uint64_t(std::llround(step_dt * 1e9));
        const native::TimescaleContext timescale_context{
                practice.mode,
                !room.id.empty(),
                map_id == native::TutorialRunner::map_id,
                !gauntlet_id.empty(),
                active_style == "segmented",
                native::style_speed(active_style)
        };
        double timescale = practice.timescale.frame(timescale_context);
        const bool tooling =
                native::tas_playing(active_style, viewer.active, spectator.has_value(), free_cameras.freecam.active());
        const bool tas_active = tooling && simulation_active && !opt.frames;
        if (tas_active) {
            tas.advance(
                    core.get(),
                    input_scheduler,
                    mouse_pump_start,
                    tick_ns,
                    input_timeline.binds(),
                    held_codes,
                    practice.noclip
            );
            timescale = tas.frame.rate;
            if (tas.frame.watch) {
                act("tasWatch");
                continue;
            }
            if (tas.seek(core.get(), input, prev, curr)) {
                stair_camera.reset();
                if (recorder.ended) {
                    BhRunState restored{};
                    if (bh_run_state(core.get(), &restored) && restored.status != 2) {
                        recorder.next_attempt();
                        run_event(heartbeat.invalidate());
                        heartbeat.restart();
                        hud.result.reset();
                    }
                }
            }
            if (tas.frame.released) {
                input_timeline.restart(input, held_codes);
                reset_feedback(false, false, true);
                audio.reset();
                if (renderer) renderer->reset_presentation();
            }
        } else {
            if (active_style == "tas") tas.clock.idle();
            input_scheduler.frame(
                    mouse_pump_start,
                    simulation_active,
                    tick_ns,
                    viewer.active ? viewer.speed : timescale,
                    opt.frames != 0
            );
        }
        frame_diagnostics.mark(native::FrameDiagnostics::kOther, SDL_GetTicksNS());
        uint64_t &sim_ns = input_scheduler.sim_ns;
        const bool held_frame = tas_active && tas.frame.rate <= 0;
        input_timeline.begin_frame(input, simulation_active && (!held_frame || tas.frame.single), now_ns);
        while (input_scheduler.due(tick_ns)) {
            const double counts_before = input.yaw_counts;
            input_scheduler.place_tick(tick_ns);
            if (!viewer.active && !tas_active && timescale != timescale_context.speed) practice.slowed = true;
            if (!viewer.active && third_person) practice.camera_used = true;
            input_timeline.take_tick(
                    input,
                    sim_ns,
                    input_scheduler.real_tick_ns(tick_ns),
                    opt.frames != 0 || (tas_active && tas.frame.single)
            );
            const double mouse_counts = input.yaw_counts - counts_before;
            // A track-style switch restarts facing where this tick's mouse motion turned the view, and drops the
            // tick's command (website session.ts command).
            const bool lesson = tutorial_runner.lesson && tutorial_runner.lesson->is_active();
            const bool can_switch = !viewer.active && !practice.noclip && !lesson;
            auto track_switch = can_switch ? native::TrackStyleSwitch::due(
                                                     core.get(),
                                                     curr,
                                                     zones,
                                                     selected_style,
                                                     active_style,
                                                     practice.infinite_flight.flying(),
                                                     float(input.yaw())
                                             )
                                           : std::nullopt;
            BhRunState timing_before{};
            bh_run_state(core.get(), &timing_before);
            prev = curr;
            const BhState tutorial_pre = curr;
            BhCmd cmd{};
            std::optional<float> live_yaw;
            if (viewer.active) {
                if (curr.tick >= viewer.session.range.to) {
                    viewer.paused = true;
                    input_scheduler.reset(SDL_GetTicksNS());
                    break;
                }
                BhSnapshot state{};
                if (!bh_replay_step(core.get(), &state)) {
                    const std::string failure = bh_last_error(core.get());
                    viewer.failed = true;
                    reset();
                    error = "Replay stopped: " + failure;
                    std::cerr << error << '\n';
                    show_menu(true);
                    input_scheduler.reset(SDL_GetTicksNS());
                    if (opt.frames) running = false;
                    break;
                }
                curr = state.player;
                bh_last_command(core.get(), &cmd);
                input.set_angles(cmd.pitch, cmd.yaw, 5);
                viewer.record_view(cmd, curr.tick);
                if (viewer.stairs_shown()) viewer.stairs.feed(core.get(), curr, step_dt);
            } else if (!track_switch) {
                const bool turns_allowed = captured
                                           && native::turn_binds_allowed(
                                                   active_style,
                                                   practice.active,
                                                   tutorial_runner.lesson && tutorial_runner.lesson->is_active(),
                                                   feedback.ssj_was_noclip
                                           );
                const auto &turns = recorder.input.active() ? recorder.input.turns : configured_turns;
                const double rate = turns.apply(input, input_timeline.held(held_codes), dt, turns_allowed);
                if (turn_admission.observe(rate, active_style == "scroll")) {
                    run_event(heartbeat.invalidate(native::RunHeartbeat::Reset::start));
                    score_notice = "Practice turn controls: local replay only";
                }
                native::InputMarks marks;
                marks.timed = input_timeline.tick_contributed();
                const bool freecam_on = free_cameras.freecam.active();
                if (!freecam_on && !(input.pulse & native::give_mask)) {
                    if (const auto give = kept_weapons.next()) {
                        input.pulse = (input.pulse & ~native::weapon_command_mask) | (give << native::give_shift);
                    }
                }
                // Whatever asked for it (the gun menu, a kept weapon after a restart), a gun no ranked run may hold
                // keeps this attempt off the Segmented board.
                const uint32_t given = (input.pulse & native::give_mask) >> native::give_shift;
                if (given && !native::ranked_command_weapon(given)) practice.gun_used = true;
                marks.null_binds = native::apply_null_binds(
                        input, input_timeline, hud.preferences().null_binds, active_style, practice.active
                );
                std::optional<native::WReleaseContext> w_release;
                if (hud.preferences().w_release) {
                    BhSettings style_settings{};
                    bh_style_settings(active_style.c_str(), &style_settings);
                    w_release = native::w_release_context(
                            active_style,
                            practice.active,
                            practice.noclip || practice.infinite_flight.on(),
                            curr,
                            style_settings.autohop != 0
                    );
                }
                marks.w_release = w_release.has_value();
                recorder.mark_input(core.get(), timing_before, marks);
                // R1: while freecam flies, the body gets the command of a player who let go of everything.
                cmd = freecam_on ? native::neutral_command(input) : input.command(w_release);
                native::apply_landfix(cmd, hud.preferences().landfix);
                if (practice.noclip) {
                    BhSnapshot snapshot{};
                    require(bh_noclip_move(&practice.flight, &cmd, dt, selected_style.c_str()),
                            core.get(),
                            "Moving noclip");
                    require(bh_practice_noclip_tick(core.get(), &practice.flight, &snapshot),
                            core.get(),
                            "Stepping practice noclip");
                    curr = snapshot.player;
                } else {
                    const auto look = input.look_sample();
                    live_yaw = cmd.yaw;
                    const auto *sample = look ? &*look : nullptr;
                    const int stepped = tooling ? bh_tas_step(core.get(), &cmd, sample, &tas.options, &curr)
                                                : bh_step_look_v2(core.get(), &cmd, sample, &curr);
                    require(stepped, core.get(), "Stepping simulation");
                    require(bh_last_command(core.get(), &cmd), core.get(), "Reading filtered command");
                    input.events(curr);
                    if (const auto notice = practice.infinite_flight.observe(core.get(), curr))
                        toast(std::string(*notice), 4000);
                    if (can_switch && (curr.events & native::event_flight_landed))
                        track_switch =
                                native::TrackStyleSwitch::landing_bonus(core.get(), selected_style, active_style);
                }
            }
            if (track_switch) {
                active_track = track_switch->track;
                restart_at = track_switch->at;
                reset();
                toast(track_switch->toast, 2000);
                input_scheduler.reset(SDL_GetTicksNS());
                break;
            }
            renderer->simulation_tick();
            eye_camera.tick(curr.grounded != 0, curr.velocity[2]);
            stair_camera.tick(core.get(), prev, curr, !viewer.active && !practice.noclip, step_dt);
            // Infinite's flight ticks feed no jump stats, SSJ, sync or announcer, as practice noclip.
            const bool flight_tick = (curr.events & native::event_flight) != 0;
            if (flight_tick)
                hud.movement.skip_jump();
            else
                hud.movement.tick_jump(cmd, curr);
            hud.tick(curr);
            hud.command_tick(cmd, curr.tick);
            if (console_binds.waiting()) {
                console_binds.advance();
                native::dispatch_console_pulses(console_binds, menu.get(), act, renderer.get(), core.get());
                refresh_command_holds();
            }
            if (input_log && !viewer.active) {
                const double moved = mouse_counts;
                input_log << curr.tick << ',' << input_frame << ',' << input_frame_ms << ',' << double(sim_ns) / 1e6
                          << ',' << moved << ',' << input_timeline.pending_counts(input) << ',' << cmd.buttons
                          << (cmd.side > 0   ? "R"
                              : cmd.side < 0 ? "L"
                                             : "")
                          << (cmd.forward > 0   ? "F"
                              : cmd.forward < 0 ? "B"
                                                : "")
                          << ',' << std::hypot(double(curr.velocity[0]), double(curr.velocity[1])) << ','
                          << int(curr.grounded != 0) << ',' << int((curr.events & 2u) != 0) << '\n';
            }
            if (curr.events & native::teleported) room_events |= 8;
            if (curr.events & 2) room_events |= 4;
            if (curr.events & (1u << 5)) {
                const bool stab = cmd.buttons & native::attack2;
                room_events |= stab ? 32 : 16;
                if (!viewer.active) bh_record_cosmetic(core.get(), stab ? 2 : 1);
            }
            if (viewer.active) {
                BhReplayEvents e{};
                if (bh_replay_events(core.get(), prev.tick, curr.tick, &e)) {
                    if (e.inspect_signal) renderer->remote_inspect_press();
                    renderer->inspect_held(e.inspect_held != 0);
                }
            }
            BhSnapshot state{};
            bh_snapshot(core.get(), &state);
            BhRunState timing{};
            bh_run_state(core.get(), &timing);
            if (timing.update_flags & (1u << 5))
                toast("Run stopped: anti-skip zone. Return to start.", 3500);
            else if (timing.update_flags & (1u << 6))
                toast("Run stopped: respawn. Return to start.", 3500);
            BhWeaponReport weapon{};
            bh_weapon_report(core.get(), &weapon);
            if (!viewer.active && (!tas_active || timescale == 1)) {
                room_bridge.publish_tick(
                        menu.get(),
                        menu_ready,
                        map_id,
                        spectator.has_value(),
                        curr,
                        cmd,
                        timing,
                        weapon,
                        active_style,
                        timescale
                );
            }
            BhAttackReport attack{};
            if (!viewer.active && recorder.started_over(timing)) {
                recorder.next_attempt();
                run_event(heartbeat.invalidate());
                heartbeat.restart();
            } else if ((timing.update_flags & 1) && recorder.unrecorded(timing)) {
                toast("This run isn't being recorded. Press R to restart.", 5000);
            }
            if (!viewer.active && !practice.active && !tutorial_practice() && !opt.frames
                && opt.runtime_smoke.empty()) {
                if (curr.events & 2) activity.jump(map_id);
                if (timing.update_flags & 1) activity.attempt(map_id);
                if ((timing.update_flags & 1) && !recorder.path.empty()) {
                    const uint64_t started = SDL_GetTicksNS();
                    run_history.start(double(started) / run_second_ns);
                    frame_log.start_run();
                    recorder.diagnostics.start(started, input_timeline.queue(), input_timeline.timed());
                }
            }
            native::HudFeedReports feed_reports;
            {
                // Jump stats. |prev| is the state before this tick, which is what the
                // plugin reads in OnPlayerRunCmd, and curr.events carries the jump.
                native::SsjState pre;
                pre.position = prev.position;
                pre.velocity = prev.velocity;
                pre.grounded = prev.grounded != 0;
                pre.on_ladder = prev.on_ladder != 0;
                const native::SsjCmd ssj_cmd{cmd.forward, cmd.side, cmd.yaw, cmd.buttons};
                native::SsjTick info;
                info.jumped = (curr.events & (1u << 1)) != 0;  // EVENT_JUMPED
                info.teleported = (curr.events & native::teleported) != 0;
                info.in_start = practice.noclip || flight_tick ? false : timing_before.in_start != 0;
                info.noclip = practice.noclip || flight_tick || feedback.ssj_was_noclip;
                if (timing_before.status == 1 && !flight_tick)
                    info.time = (timing_before.last_tick - timing_before.start_tick) * step_dt;
                hud.configure_feedback(feedback);
                const bool history_ready = feedback.history_ready(pre.grounded, info.in_start, info.noclip);
                if (history_ready) {
                    if (const auto report = feedback.ssj.tick(pre, ssj_cmd, info)) {
                        hud.ssj_report(*report);
                        feedback.ssj_gain = report->gain;
                    }
                    if (const auto report = feedback.jhud.tick(pre, ssj_cmd, info)) {
                        hud.jhud.show(*report, curr.tick, step_dt);
                        feed_reports.every_jump = native::spectate_input::Jump{feedback.jhud.last_ssj(), report->jss};
                    }
                    if (const auto report = feedback.ssj_sixth.tick(pre, ssj_cmd, info))
                        feed_reports.sixth_jump = native::spectate_input::Jump{*report, {}};
                    // Your six-jump gain log: the menu shows it and passes it to a room (ui/gain-logs-native.ts).
                    const auto log = feedback.gain_logs.tick(pre, ssj_cmd, info);
                    if (log && !viewer.active && menu && menu_ready)
                        menu->evaluate_js(
                                native::gain_log_script(
                                        *log, active_style, !practice.counts() || turn_admission.local_only
                                )
                        );
                }
                hud.jhud.expire(curr.tick);
                if (timing.update_flags & 1) ghost_compare.restart();  // started
                feedback.ssj_was_in_start = timing.in_start != 0;
                feedback.ssj_was_noclip = state.movement_mode == 1;  // Mode::Noclip
                BhSettings trainer_settings{};
                const auto &style = viewer.active ? viewer.session.style : active_style;
                if (viewer.active)
                    trainer_settings = viewer.session.settings;
                else
                    bh_style_settings(style.c_str(), &trainer_settings);
                // v28+ Auto-strafe steps last tick's view; the turn judged is from it to the live mouse (session.ts).
                std::optional<double> turn_yaw;
                if (!viewer.active && style == "autostrafe" && trainer_settings.physics >= 28 && live_yaw)
                    turn_yaw = *live_yaw;
                native::feed_strafe_trainer(
                        feedback,
                        hud.preferences(),
                        curr,
                        ssj_cmd,
                        trainer_settings,
                        style,
                        step_dt,
                        info.noclip,
                        native::air_speed_gain(core.get()),
                        turn_yaw
                );
            }
            BhSurfaceProbe surface{};
            surface.water_z = std::numeric_limits<float>::quiet_NaN();
            const bool surface_found =
                    bh_surface_at(core.get(), curr.position[0], curr.position[1], curr.position[2], &surface) != 0;
            const double water_depth =
                    surface_found ? surface.water_z - curr.position[2] : std::numeric_limits<double>::quiet_NaN();
            static const std::array<const char *, 6> surfaces = {"concrete", "metal", "wood", "grass", "tile", "water"};
            const bool attacked = bh_attack_report(core.get(), &attack);
            if (!viewer.active) {
                scope.observe(weapon, attacked ? &attack : nullptr);
                third_person_events.tick(weapon, attacked ? &attack : nullptr, step_dt);
                if (curr.events & native::teleported) third_person_events.snap();
            }
            audio.set_style(viewer.active ? viewer.session.info.value("style", active_style) : active_style);
            BhJumpObservation jump_observation{};
            const bool observed_jump = bh_jump_observation(core.get(), &jump_observation) != 0;
            hud.movement.color_blind = hud.preferences().color_blind;
            hud.movement.feed(
                    observed_jump ? &jump_observation : nullptr,
                    timing,
                    step_dt,
                    active_style,
                    hud.preferences().long_jump,
                    timing_before.in_start != 0,
                    practice.noclip || flight_tick
            );
            feed_reports.start_pre = std::exchange(hud.movement.start_pre_change, std::nullopt);
            if (!viewer.active && room_bridge.inputs.on) {
                BhSettings feed_settings{};
                bh_style_settings(active_style.c_str(), &feed_settings);
                native::send_hud_feed(
                        room_bridge,
                        cmd,
                        curr,
                        native::air_speed_gain(core.get()),
                        practice.noclip || flight_tick,
                        feed_settings,
                        step_dt,
                        feed_reports,
                        native::items_of(core.get())
                );
            }
            if (const auto pitch =
                        native::trainer_jump_sound(hud.preferences(), feedback.strafe_trainer.take_landing()))
                audio.play("count_tick", 1.6f, *pitch);
            std::optional<double> split_delta;
            if (!viewer.active) {
                if (timing.update_flags & (1 | 4)) split_book.start();
                if (timing.update_flags & 16)
                    split_delta = split_book.reach(
                            active_style, timing.track, timing.split_count, timing.seconds, hud.extras.personal_best
                    );
                if (!room.spectator_target)
                    audio.run_speed(timing.status == 1, std::hypot(curr.velocity[0], curr.velocity[1]));
            }
            audio.tick(
                    state,
                    timing,
                    weapon,
                    attacked ? &attack : nullptr,
                    step_dt,
                    surfaces[std::clamp(surface.surface, 0, 5)],
                    water_depth,
                    observed_jump ? &jump_observation : nullptr,
                    split_delta
            );
            if (timing.update_flags & 16) {
                hud.split_reached(timing.split_count, timing.seconds, split_delta);
            }
            if (!viewer.active) kept_weapons.observe(weapon);
            const uint32_t slot = weapon.active == weapon.primary ? 1 : weapon.active == weapon.secondary ? 2 : 3;
            if (slot != observed_slot) {
                last_slot = observed_slot;
                observed_slot = slot;
            }
            if (curr.events & native::teleported) prev = curr;
            input_scheduler.consume(tick_ns);
            BhRunState tick_run{};
            if (viewer.active || !zones.empty())
                require(bh_run_state(core.get(), &tick_run), core.get(), "Reading native timer");
            if (tutorial_runner.lesson && tutorial_runner.lesson->is_active() && !viewer.active) {
                BhCmd filtered = cmd;
                bh_last_command(core.get(), &filtered);
                const auto result = tutorial_runner.tick(
                        tutorial_pre, curr, filtered, curr.events, dt, tick_run, cache, json_writer
                );
                if (result.next_lesson >= 0 && result.next_lesson < 4) {
                    constexpr const char *ids[] = {"jump", "strafe", "speed", "final"};
                    start_tutorial(ids[result.next_lesson], false);
                    input_scheduler.reset(SDL_GetTicksNS());
                    break;
                }
            }

            // Finish the recording on the exact native tick, before any further catch-up steps.
            if (!viewer.active && tick_run.status == 2 && !recorder.ended) {
                recorder.diagnostics.stop(SDL_GetTicksNS(), input_timeline.queue());
                reset_input_timing();
                break;
            }
        }
        if (tas_active && tas.frame.samples && !room.id.empty()) {
            const auto camera = input_timeline.preview(input);
            const BhCmd view{0, 0, float(camera.yaw()), float(camera.pitch), 0};
            room_bridge.tas_samples(
                    menu.get(),
                    menu_ready,
                    map_id,
                    core.get(),
                    curr,
                    view,
                    tas.frame.samples,
                    tas.frame.rate,
                    tas.frame.ahead,
                    step_dt
            );
        }
        room_bridge.send_poses(menu.get(), menu_ready, map_id);
        if (voice_load)
            voice_load->frame(epoch_ms(), audio.output_volume());
        else
            room_bridge.send_voice(
                    menu.get(),
                    menu_ready,
                    epoch_ms(),
                    audio.output_volume(),
                    captured && focused && !chat.active && !(menu && menu->visible())
            );
        hud.publish_movement_chat(chat, epoch_ms() / 1000.);
        frame_diagnostics.mark(native::FrameDiagnostics::kSimulation, SDL_GetTicksNS());
        frame_diagnostics.input(input_timeline.queue());
        BhRunState run_state{};
        if (core) {
            if (viewer.active || !zones.empty())
                require(bh_run_state(core.get(), &run_state), core.get(), "Reading native timer");
            practice.segment_status(bh_segment_loads(core.get()), active_style == "tas");
            if (!viewer.active && !practice.active) {
                const auto length = run_length.observe(run_state);
                if (length.passed_ranked) toast(native::past_ranked_length_notice, native::run_length_notice_ms);
                if (length.ended_unfinished) {
                    std::string reason;
                    const auto stop =
                            native::RunLength::stop_reason(native::RunLength::last_summary(core.get()), reason);
                    if (stop == native::RunLength::Stop::failed)
                        toast(native::RunLength::failure_notice(reason), native::run_length_notice_ms);
                    if (stop == native::RunLength::Stop::capped && !recorder.path.empty()) {
                        recorder.ended = true;
                        try {
                            native::RunLength::write_capped(core.get(), recorder.path);
                            replay_library.archive(
                                    data_location::utf8(data_location::from_utf8(recorder.path).filename()),
                                    native::RunLength::capped_summary(
                                            {{"map", map_id},
                                             {"style", active_style},
                                             {"track", run_state.track},
                                             {"timingPolicy", native::timing_policy},
                                             {"finishedAt", epoch_ms()},
                                             {"client", identity.value("build", std::string("local"))}},
                                            run_state,
                                            dt
                                    ),
                                    false
                            );
                            refresh_replays();
                            toast(native::capped_recording_notice, native::run_length_notice_ms);
                        } catch (const std::exception &failure) {
                            error = failure.what();
                        }
                    }
                }
            }
            if (!practice.active && !viewer.active && active_style != "segmented" && active_style != "tas"
                && run_state.status == 1 && run_state.recording && !run_length.too_long(run_state)) {
                const bool started_run = heartbeat.start != run_state.start_tick;
                if (started_run) {
                    run_event(heartbeat.invalidate(native::RunHeartbeat::Reset::generation));
                    heartbeat.begin(run_state.start_tick);
                }
                if (started_run || now - heartbeat.time >= std::chrono::seconds(4)) {
                    run_event(heartbeat.fold(core.get(), run_state));
                    heartbeat.sent(now);
                }
            } else if (run_state.status == 0 && heartbeat.start) {
                run_event(heartbeat.invalidate(native::RunHeartbeat::Reset::start));
            }
            const bool run_too_short = run_state.status == 2 && native::too_short(run_state);
            const bool just_finished = !viewer.active && run_state.status == 2 && !recorder.ended;
            if (just_finished) {
                // A run started over in another track's start zone is compared with that track's best.
                if (run_state.track != active_track) hud.context(replay_list, map_id, active_style, run_state.track);
                const bool record_known = world_record_generation == heartbeat.generation;
                finish_card.finish(
                        hud,
                        audio,
                        {.attempt = heartbeat.generation,
                         .run = run_state,
                         .map = map_id,
                         .style = active_style,
                         .counts = practice.counts() && !turn_admission.local_only && !run_too_short,
                         .world_record = record_known && !native::fun_style(active_style) ? known_world_record
                                                                                          : std::nullopt,
                         .on_map = run_history.total(activity, map_id),
                         .reduced_motion = menu_reduced_motion,
                         .now = double(SDL_GetTicksNS()) / 1e9}
                );
                if (run_too_short && practice.counts()) hud.result.too_short(native::too_short_line);
                const bool best_here =
                        practice.counts() && !turn_admission.local_only && !run_too_short
                        && split_book.finish(active_style, run_state.track, run_state.seconds, epoch_ms());
                if (best_here) json_writer.write(cache / "run-splits.json", split_book.snapshot());
            }
            const bool practice_attempt = !practice.counts();
            if (just_finished) recorder.finish();
            if (practice_attempt && just_finished) {
                const native::SegmentedReasons reasons{
                        active_style,
                        map_id == native::TutorialRunner::map_id,
                        practice.camera_used,
                        practice.gun_used,
                        turn_admission.local_only,
                        practice.spawn_used,
                        practice.slowed,
                        run_length.too_long(run_state)
                };
                native::SegmentedOffer details{
                        heartbeat.generation,
                        map_id,
                        recorder.path,
                        {},
                        run_state.track,
                        run_state.seconds,
                        {{"map", map_id},
                         {"style", "segmented"},
                         {"track", run_state.track},
                         {"time", run_state.seconds},
                         {"timeMs", native::score_ms(run_state.seconds)},
                         {"timingPolicy", native::timing_policy},
                         {"jumps", run_state.jumps},
                         {"strafes", run_state.strafes},
                         {"sync", run_state.sync_percent},
                         {"finishedAt", epoch_ms()},
                         {"client", identity.value("build", std::string("local"))},
                         {"eligible", true},
                         {"rankedTooLong", false}},
                        {{"sensitivity", input.sensitivity * prefs.m_yaw / native::kDegreesPerCount}}
                };
                if (const auto line = practice_segmented.finish(core.get(), reasons, std::move(details)))
                    toast(std::string(*line), 8000);
            }
            if (!practice_attempt && just_finished) {
                practice_segmented.replaced();
                if (!recorder.path.empty()) {
                    try {
                        const auto replay_bytes = recorder.write(core.get());
                        // The runner's shape, fit and FOV, so a replay can be watched as it was played.
                        const auto runner_view = native::runner_view_json(
                                native::runner_view(
                                        renderer ? renderer->current_graphics() : native::GraphicsSettings{},
                                        native::shown_window(window.get(), preferences),
                                        prefs.fov
                                )
                        );
                        // Local vault failures cannot withhold an otherwise valid replay submission.
                        const auto id = data_location::utf8(data_location::from_utf8(recorder.path).filename());
                        if (recorder.saved)
                            replay_library.archive(
                                    id,
                                    {{"map", map_id},
                                     {"style", active_style},
                                     {"track", run_state.track},
                                     {"time", run_state.seconds},
                                     {"timeMs", native::score_ms(run_state.seconds)},
                                     {"timingPolicy", native::timing_policy},
                                     {"jumps", run_state.jumps},
                                     {"strafes", run_state.strafes},
                                     {"sync", run_state.sync_percent},
                                     {"finishedAt", epoch_ms()},
                                     {"client", identity.value("build", std::string("local"))},
                                     {"view", runner_view},
                                     {"eligible",
                                      !turn_admission.local_only && bool(run_state.recording_valid)
                                              && !run_length.too_long(run_state) && !run_too_short},
                                     {"rankedTooLong", run_length.too_long(run_state)}},
                                    prefs.capture_pb_screenshots
                            );
                        else
                            toast("This run's replay couldn't be saved on this device.", 8000);
                        refresh_replays();
                        if (recorder.saved && !turn_admission.local_only && !run_too_short && active_style == "autohop"
                            && run_state.track == 0) {
                            const auto old = backdrop_pbs.find(map_id);
                            if (old == backdrop_pbs.end() || !old->is_object()
                                || native::score_ms(run_state.seconds) < native::score_ms(*old, "seconds")) {
                                backdrop_pbs[map_id] = {
                                        {"id",
                                         native::data_location::utf8(
                                                 native::data_location::from_utf8(recorder.path).filename()
                                         )},
                                        {"seconds", run_state.seconds},
                                        {"timeMs", native::score_ms(run_state.seconds)}
                                };
                                json_writer.write(cache / "backdrop-pbs.json", backdrop_pbs);
                            }
                        }
                        auto play = run_history.play(activity, map_id, prefs, recorder.input.turns);
                        play["view"] = runner_view;
                        if (run_too_short)
                            run_event(heartbeat.invalidate());
                        else if (run_length.too_long(run_state))
                            run_event(native::RunRecorder::too_long_finish_event(run_state.track));
                        else
                            run_event(recorder.finish_event(
                                    run_state.track,
                                    run_state.seconds,
                                    replay_bytes,
                                    play,
                                    {{"sensitivity", input.sensitivity * prefs.m_yaw / .022}}
                            ));
                        std::cout << "Native finish " << run_state.seconds << " seconds; replay " << recorder.path
                                  << '\n';
                    } catch (const std::exception &e) {
                        hud.result.failed(
                                "Not submitted: this run's replay couldn't be made.", double(SDL_GetTicksNS()) / 1e9
                        );
                        error = std::string("Replay was not submitted: ") + e.what();
                        std::cerr << error << '\n';
                    }
                }
            }
            if (just_finished) recorder.carry_on(core.get());
            if (active_style != "tas"
                && hud.auto_restart_due(
                        auto_restart,
                        heartbeat.generation,
                        run_state,
                        world_record_generation == heartbeat.generation ? known_world_record : std::nullopt,
                        hud.extras.ghost_target(
                                map_id, active_style, active_track, ghosts.enabled && ghosts.slots[0].loaded()
                        ),
                        practice.active || turn_admission.local_only || viewer.active || room_modes.has_race()
                                || (tutorial_runner.lesson && tutorial_runner.lesson->is_active()) || !captured
                )) {
                if (hud.preferences().auto_restart_sound)
                    audio.play("countdown_tick");
                else
                    act("restart", false, true);
            }
        }
        audio.card_plays_finish = !viewer.active;
        const native::FinishCard::Turn card_turn{
                .now = double(SDL_GetTicksNS()) / 1e9,
                // The result stays up until the next attempt.
                .finished = core && run_state.status == 2 && !room.spectator_target,
                .running = core && native::hud_clock_going(run_state),
                .covered = (menu && menu->visible()) || viewer.active || hud_editor.active() || !prefs.hud
        };
        finish_card.frame(hud, audio, card_turn, [&](const std::string &script) {
            if (menu && menu_ready) menu->evaluate_js(script);
        });
        // Finish processing, including replay encoding, happens before the draw.
        frame_diagnostics.mark(native::FrameDiagnostics::kOther, SDL_GetTicksNS());
        int width = 0, height = 0;
        SDL_GetWindowSizeInPixels(window.get(), &width, &height);
        const bool window_on_screen = native::window_on_screen(window.get(), focused);
        const bool backdrop_new = !renderer && backdrop && backdrop->drawable() && backdrop_shown != backdrop->map();
        const bool backdrop_moving = menu && menu->supports_backdrop() && focused && !menu_reduced_motion;
        // Scripted runs count and capture frames, and the low latency swapchain's waits expect one present a frame.
        const bool draw_frame =
                opt.frames || opt.hidden || !opt.menu_smoke.empty() || !opt.runtime_smoke.empty()
                || low_latency.active()
                || idle_redraw.due(
                        {.on_screen = window_on_screen,
                         .covered = menu && menu->visible() && menu->covers_window() && !simulation_active,
                         .moving = renderer ? true : backdrop_moving,
                         .wanted = backdrop_new || recorder.pending_capture || display_guard.checking()
                                   || display_tryout.active() || (gameplay_backdrop_due && menu && menu->visible()),
                         .width = width,
                         .height = height},
                        SDL_GetTicksNS()
                );
        low_latency.render_start(width, height);
        if (renderer && !video.preparing()) {
            const float blend = held_frame                           ? float(tas.frame.blend)
                                : (opt.frames || !simulation_active) ? 1.0f
                                                                     : float(input_scheduler.seconds() / step_dt);
            float eye[3];
            for (int i = 0; i < 3; ++i)
                eye[i] = prev.position[i] + (curr.position[i] - prev.position[i]) * blend;
            float eye_hull_top = native::blended_hull_top_z(prev, curr, blend);
            eye[2] += prev.view_offset_z + (curr.view_offset_z - prev.view_offset_z) * blend;
            BhSnapshot state{};
            bh_snapshot(core.get(), &state);
            renderer->set_replay_actor(nullptr, 0, 0);
            if (tutorial_runner.demo && ghosts.enabled && ghosts.handle && prefs.show_ghost && !viewer.active
                && !spectator) {
                BhGhostFrame ghost{};
                const uint32_t tick = ghosts.info.value("startTick", 0u) + curr.tick - tutorial_runner.demo_start;
                if (bh_ghost_frame(core.get(), ghosts.handle, tick, &ghost)) {
                    renderer->set_replay_actor(ghost, "outfit-cream", renderer->ghost_loadout(0), prefs.ghost_opacity);
                } else {
                    ghosts.enabled = false;
                    tutorial_runner.demo = false;
                }
            }
            BhRunState display_run = run_state;
            std::string display_style = viewer.active ? viewer.session.info.value("style", active_style) : active_style;
            std::optional<native_render::Actor> spectated_actor;
            const double steady_seconds = std::chrono::duration<double>(now.time_since_epoch()).count();
            auto actors = room.actors(steady_seconds);
            auto camera_input = input_timeline.preview(input);
            // Show turnbind motion between ticks too, so turning is smooth at any frame rate.
            if (simulation_active && !viewer.active && !spectator) {
                const auto &turns = recorder.input.active() ? recorder.input.turns : configured_turns;
                const bool allowed = captured
                                     && native::turn_binds_allowed(
                                             active_style,
                                             practice.active,
                                             tutorial_runner.lesson && tutorial_runner.lesson->is_active(),
                                             feedback.ssj_was_noclip
                                     );
                turns.apply(
                        camera_input,
                        input_timeline.binds().held(held_codes),
                        std::clamp(input_scheduler.seconds(), 0.0, dt),
                        allowed
                );
            }
            std::string shown_notice = tutorial_runner.lesson && tutorial_runner.lesson->is_active() && !viewer.active
                                               ? tutorial_runner.lesson->notice()
                                               : score_notice;

            renderer->set_player_glow(player_glow);
            if (!spectator) renderer->set_spectated_actor(std::nullopt);
            renderer->set_viewmodel_weapon(std::nullopt);
            renderer->set_viewmodel_visible(prefs.viewmodel && !opt.camera && (!viewer.active || viewer.weapon_eye));
            renderer->set_source_look(prefs.source_look);
            renderer->set_reduced_motion(menu_reduced_motion);
            if (spectator) {
                spectated_actor = room.spectated(steady_seconds);
                const auto &target = spectated_actor;
                if (target) {
                    renderer->set_spectated_actor(*target);
                    for (int k = 0; k < 3; k++) {
                        eye[k] = target->frame.position[k];
                        state.player.position[k] = target->frame.position[k];
                        state.player.velocity[k] = target->frame.velocity[k];
                    }
                    eye[2] += target->frame.view_offset_z;
                    eye_hull_top = target->frame.position[2] + native::hull_top_units(!!(target->frame.flags & 1));
                    state.player.tick = target->frame.tick;
                    state.player.view_offset_z = target->frame.view_offset_z;
                    state.player.grounded = !!(target->frame.flags & 2);
                    state.player.crouched = !!(target->frame.flags & 1);
                    native::spectate_input::to_game_speed(
                            state.player.velocity,
                            watched_hud.speed(),
                            room.game_speed(*spectator),
                            room.in_tas(*spectator)
                    );
                    // The speed graph draws the watched player's speed, a bar per tick of theirs, as on the website.
                    hud.tick(state.player);
                    BhRunState watched_run{};
                    std::string watched_style;
                    room.spectator_run(watched_run, watched_style, *spectator, steady_seconds, epoch_ms());
                    watched_hud.frame(
                            hud, feedback, room.watched_feed, target->frame.tick, watched_style, steady_seconds
                    );
                    camera_input.set_angles(target->frame.pitch, target->frame.yaw);
                    renderer->set_cosmetics(target->outfit, target->loadout, target->charm);
                    renderer->set_player_glow(target->playerGlow);
                    renderer->set_viewmodel_weapon(target->frame.weapon);
                    actors.erase(
                            std::remove_if(
                                    actors.begin(), actors.end(), [&](const auto &a) { return a.id == target->id; }
                            ),
                            actors.end()
                    );
                } else {
                    renderer->set_spectated_actor(std::nullopt);
                    renderer->set_viewmodel_visible(false);
                }
            }
            bool external_camera = false;
            if (viewer.active) {
                camera_controls.consume_all();
                camera_controls.held = chat.active ? 0 : input.held;
                if (viewer.camera.mode == "free")
                    viewer.camera.move(
                            camera_controls,
                            frame_seconds,
                            held_codes.contains("ShiftLeft") || held_codes.contains("ShiftRight")
                    );
                viewer.smooth(state.player, prev, curr, blend, camera_input);
                viewer.camera.sample(
                        core.get(),
                        state.player,
                        camera_input.yaw(),
                        camera_input.pitch,
                        curr.tick * step_dt,
                        eye,
                        camera_input,
                        frame_seconds,
                        viewer.stair_offset(core.get(), curr, blend)
                );
                external_camera = viewer.camera.third_person();
            } else if (spectator ? free_cameras.spectator.chase() : third_person) {
                third_camera.sample(
                        core.get(),
                        state.player,
                        camera_input.yaw(),
                        camera_input.pitch,
                        steady_seconds,
                        eye,
                        camera_input,
                        frame_seconds
                );
                external_camera = true;
            }
            // Freecam or spectator free look flies on from wherever the view above put the camera.
            if (!viewer.active && !opt.camera) {
                const auto keys = native::free_look_keys(input_timeline.binds(), held_codes);
                external_camera |=
                        free_cameras.place(spectator.has_value(), eye, camera_input, keys, input, frame_seconds);
            }
            const bool own_eyes = !viewer.active && !external_camera && !spectator && !opt.camera;
            // Stair smoothing goes on before the ceiling clearance, so a ceiling still caps the eye.
            const bool walking_eye = own_eyes && !practice.noclip && !practice.infinite_flight.flying();
            if (viewer.active)
                stair_camera.reset();
            else
                eye[2] += float(stair_camera.frame(core.get(), curr, blend, walking_eye, step_dt));
            // The player you spectate glides on their stairs too, in their eyes only.
            const double watched_stairs = spectator ? spectate_stairs.frame(
                                                              *spectator,
                                                              room.spectated_span(),
                                                              room.spectated_snapped(),
                                                              free_cameras.spectator.free()
                                                      )
                                                    : 0;
            if (!external_camera) eye[2] += float(watched_stairs);
            // The replay camera does this itself for its in-eye view; flying in noclip there is nothing to stay under.
            if (!viewer.active && !external_camera && (spectator || !practice.noclip))
                eye[2] = native::clear_eye_z(core.get(), eye[0], eye[1], eye_hull_top, eye[2]);
            // Only ever down from the eye, so it can't lift the camera into a ceiling.
            if (own_eyes) {
                const bool flying = practice.noclip || practice.infinite_flight.on();
                const double motion = native::motion_scale(menu_reduced_motion);
                eye_camera.frame(frame_seconds, std::hypot(curr.velocity[0], curr.velocity[1]), flying, motion);
                eye[2] += float(eye_camera.height());
            } else
                eye_camera.skip_frame();
            if (spectator) room.spectator_run(display_run, display_style, *spectator, steady_seconds, epoch_ms());
            hud.tas.active = tooling;
            if (tooling) hud.tas.update(tas.clock.state(), tas.clock.speed(), tas.options.mode);
            hud.extras.watched.on = spectator.has_value();
            hud.extras.watched.practice = spectator && room.watched_line(*spectator, hud.extras.watched.line);
            if (!prefs.show_players) actors.clear();
            // The selected route also decides which actor route-only hides on this first frame.
            renderer->route_context(active_track, active_style, !viewer.active && !spectator && !tutorial_runner.demo);
            native::PrimaryGhost primary_ghost;
            native::GhostCompare::Racing racing_ghosts{};
            if (!viewer.active && !spectator && !tutorial_runner.demo && prefs.show_ghost) {
                const native::GhostFrameContext ghost_context{
                        core.get(), run_state, curr.tick, blend, active_track, active_style, outfit, prefs.ghost_opacity
                };
                primary_ghost = native::append_ghost_actors(ghosts, *renderer, ghost_context, actors);
                racing_ghosts = native::racing_ghost_paths(ghosts, *renderer, ghost_context);
            }
            hud.extras.ping = room.ping;
            hud.extras.ghost_keys(primary_ghost.shown ? &primary_ghost.command : nullptr);
            ghost_compare.frame(
                    racing_ghosts, prefs.ghost_compare, native::ghost_compare_frame(run_state, prev, curr, step_dt)
            );
            hud.extras.show_ghost_split(ghost_compare.split(), ghost_compare.delta(0));
            hud.extras.ghost_speed.show(ghost_compare.speed_delta());
            if (viewer.active)
                third_person_events.replay_frame(core.get(), curr.tick);
            else
                third_person_events.own_frame();
            if (external_camera) {
                renderer->set_viewmodel_visible(false);
                BhWeaponReport held{};
                bh_weapon_report(core.get(), &held);
                // A replay's bunny poses on each tick's own state and blends between ticks (actor_ticks.hpp).
                auto self = native_render::own_actor(
                        viewer.active ? native_render::at_tick(state, curr) : state,
                        input.pitch,
                        input.yaw(),
                        held.active
                );
                if (viewer.active) self.tickBlend = blend;
                BhCmd last_command{};
                if (bh_last_command(core.get(), &last_command)) self.sidemove = last_command.side;
                self.outfit = viewer.active ? viewer.runner_outfit : outfit;
                self.loadout = viewer.active ? viewer.runner_loadout : held_knife.loadout();
                self.charm = viewer.active ? viewer.runner_charm : charm_loadout;
                self.emptyHand = viewer.active && !viewer.weapon_third;
                self.playerGlow = player_glow;
                third_person_events.apply(self);
                if (viewer.active && !viewer.preroll.empty()) {
                    renderer->preroll_actor(self, viewer.preroll, step_dt);
                    self.snapped = false;
                }
                if (spectator) {
                    if (const auto target = room.spectated(steady_seconds)) {
                        self = *target;
                        self.opacity = 1;
                    }
                }
                actors.push_back(self);
            }
            viewer.preroll.clear();
            if (opt.camera) {
                for (int k = 0; k < 3; k++)
                    eye[k] = (*opt.camera)[k];
                camera_input.set_angles((*opt.camera)[3], (*opt.camera)[4]);
            }
            const bool local_scope = !viewer.active && !spectator && !external_camera && !opt.camera;
            if (local_scope && simulation_active) scope.frame(frame_seconds);
            renderer->use_runner_view(viewer.active ? viewer.runner_view : std::nullopt);
            const float view_fov = viewer.active && viewer.runner_view ? float(viewer.runner_view->fov) : prefs.fov;
            const float own_fov = prefs.fov + float(eye_camera.fov());
            const float still_fov = local_scope ? scope.fov(own_fov) : view_fov;
            renderer->set_camera_fov(
                    native::FinishCard::pushed_fov(hud.result, still_fov, double(SDL_GetTicksNS()) / 1e9)
            );
            if (local_scope && scope.scoped()) renderer->set_viewmodel_visible(false);
            const bool world_record_finish =
                    !viewer.active && !spectator && !practice.active && !turn_admission.local_only
                    && display_run.recording_valid && world_record_generation == heartbeat.generation
                    && known_world_record && !native::fun_style(display_style)
                    && native::score_ms(display_run.seconds) < native::score_ms(*known_world_record);
            renderer->set_zone_state(display_run.track, display_run, world_record_finish);
            renderer->set_flashlight(flashlight);
            renderer->set_pixel_density(SDL_GetWindowPixelDensity(window.get()));
            audio.listener(eye, camera_input.yaw());
            map_audio.frame(
                    core.get(),
                    eye,
                    camera_input.yaw(),
                    camera_input.pitch,
                    double(SDL_GetTicksNS()) / 1e9,
                    !viewer.active || (!viewer.paused && !viewer.controls.dragging),
                    audio.map_audible()
            );
            if (focused && captured && !opt.frames) {
                for (const auto &actor : actors)
                    if (actor.id != native_render::own_actor_id)
                        audio.spatial_actor(actor, frame_seconds, actor.id.starts_with("ghost-"));
                if (spectated_actor && !external_camera) audio.spatial_actor(*spectated_actor, frame_seconds, false);
            }
            native::update_compare_actor(*renderer, replay_compare, curr.tick, viewer.session.range, viewer.active);
            renderer->surface_tools_frame(
                    curr, input, simulation_active && captured && !viewer.active && !spectator, spectator.has_value()
            );
            paint_store.frame(renderer->paint_marks(), double(SDL_GetTicksNS()) / run_second_ns, json_writer);
            renderer->landing_context(
                    spectator.has_value() || practice.noclip || practice.infinite_flight.flying(),
                    practice.active || tutorial_practice(),
                    viewer.active,
                    steady_seconds
            );
            if (!room.id.empty() || ghosts.enabled) renderer->expect_room_actors();
            renderer->set_room_actors(actors);
            renderer->set_world_time(native::world_visual_seconds(prev.tick, curr.tick, blend, step_dt, viewer.active));
            const double render_seconds = (viewer.active || opt.frames)
                                                  ? curr.tick * step_dt
                                                  : std::chrono::duration<double>(now - started).count();
            if (draw_frame) renderer->draw(width, height, eye, camera_input, &state, render_seconds);
            for (const auto cue : renderer->inspect_cues())
                audio.inspect_cue(cue);
            renderer->clear_inspect_cues();
            renderer->draw_measure_label(
                    hud,
                    renderer->camera(eye, camera_input.yaw(), camera_input.pitch, float(width) / height),
                    eye,
                    width,
                    height
            );
            if ((!menu || !menu->visible()) && !opt.camera && prefs.hud) {
                const auto matrix = renderer->camera(
                        eye, camera_input.yaw(), camera_input.pitch, float(width) / std::max(height, 1)
                );
                room_bridge.tag_sights.begin(steady_seconds, eye);
                native::draw_name_tags(
                        hud,
                        width,
                        height,
                        prefs.hud_scale,
                        matrix.data(),
                        actors,
                        room,
                        room_bridge.tag_sights,
                        hud.preferences().tags_players,
                        prefs.ghost_tag,
                        hud.preferences().tags_through_walls,
                        native::NameTagTrace{core.get(), eye},
                        steady_seconds,
                        renderer->output_view(width, height),
                        room_bridge.voice().talking_slots()
                );
                const auto *primary_actor = native::find_primary_ghost(actors);
                if (primary_actor && prefs.ghost_tag)
                    native::draw_ghost_name_tag(
                            hud,
                            width,
                            height,
                            prefs.hud_scale,
                            matrix.data(),
                            *primary_actor,
                            hud.extras.ghost_name.view(),
                            hud.extras.ghost_seconds,
                            hud.extras.ghost_tag_delta.view(),
                            hud.preferences().tags_through_walls,
                            native::NameTagTrace{core.get(), eye},
                            renderer->output_view(width, height)
                    );
            }
            std::string gauntlet_line, gauntlet_delta;
            bool gauntlet_good = false;
            if (!gauntlet_id.empty() && gauntlet_progress.is_object()) {
                const bool timed = run_state.status == 1;
                const double total = gauntlet_progress.at("before").get<double>() + (timed ? run_state.seconds : 0);
                char formatted[80];
                std::snprintf(formatted, sizeof(formatted), "%02u:%06.3f", unsigned(total) / 60, std::fmod(total, 60));
                gauntlet_line = "Gauntlet " + std::to_string(gauntlet_progress.at("idx").get<unsigned>() + 1) + "/"
                                + std::to_string(gauntlet_progress.at("maps").get<unsigned>()) + " | " + formatted;
                if (timed && !gauntlet_progress.at("pbSplit").is_null()) {
                    const auto delta = run_state.seconds - gauntlet_progress.at("pbSplit").get<double>();
                    std::snprintf(formatted, sizeof(formatted), "%+.3fs", delta);
                    gauntlet_delta = formatted;
                    gauntlet_good = delta < 0;
                }
            }
            if (gauntlet_line.empty()) gauntlet_line = daily_line;
            hud.extras.flight_line.assign(
                    practice.infinite_flight.flying() ? native::InfiniteFlight::hud_line : std::string_view()
            );
            auto spectator_bar = free_cameras.hud(
                    hud.extras,
                    spectator.has_value(),
                    spectated_actor.has_value(),
                    spectated_actor ? std::string_view(spectated_actor->name)
                    : spectator     ? room.player_name(*spectator)
                                    : std::string_view(),
                    input_timeline.binds()
            );
            if (spectator) spectator_bar.look = native::watched_name_look(room.appearance(*spectator), *spectator);
            spectator_bar.seconds = steady_seconds;
            // The crosshair is sized in CSS pixels, like the website's: the display's scale, not the HUD's.
            hud.set_display_scale(SDL_GetWindowDisplayScale(window.get()));
            const auto area = viewer.hud_area(
                    native::hud_area(renderer->output_view(width, height), width, height),
                    height,
                    SDL_GetWindowPixelDensity(window.get())
            );
            native::HudViewport hud_viewport(gl, area, width, height);
            native::HudFrame{
                    core.get(),
                    hud,
                    hud_layout,
                    prefs,
                    practice,
                    feedback,
                    mouse_diagnostics,
                    frame_diagnostics,
                    viewer,
                    chat,
                    room,
                    room_modes,
                    gun_menu,
                    trigger_menu,
                    race_picker,
                    leave_hold,
                    restart_guard,
                    curr,
                    float(camera_input.pitch),
                    float(camera_input.yaw()),
                    state,
                    display_run,
                    run_state,
                    map_id,
                    active_style,
                    display_style,
                    shown_notice,
                    gauntlet_line,
                    gauntlet_delta,
                    gauntlet_good,
                    display_fps,
                    steady_seconds,
                    area.width,
                    area.height,
                    (!menu || !menu->visible() || viewer.ui_shown) && !opt.camera,
                    video.preparing(),
                    held_action("scoreboard") || show_scores,
                    weapon_context(),
                    hud_editor,
                    hud_demo,
                    SDL_GetWindowDisplayScale(window.get()),
                    hud_editor_bind.empty() ? std::string() : native::hud_key_label(hud_editor_bind.front()),
                    free_cameras.picker,
                    spectator_bar,
                    free_cameras.flying(spectator.has_value()),
                    &look_menu,
                    menu_cursor.pointer(),
                    &numbered_menus.copy_start,
                    menu_reduced_motion,
                    &room_bridge.voice(),
                    spectator ? watched_hud.command(room.watched_feed, steady_seconds) : nullptr
            }
                    .draw();
        }
        // Capture only the finished gameplay framebuffer, before any menu/backdrop layer.
        if (recorder.pending_capture) {
            const auto pending = *recorder.pending_capture;
            recorder.pending_capture.reset();
            if (renderer && pending.second == map_id && width > 0 && height > 0) {
                still_encoder.submit(
                        native::StillEncoder::Purpose::screenshot,
                        native::read_backbuffer(gl, width, height),
                        pending.first
                );
            }
        }
        if (auto screenshot = still_encoder.take(native::StillEncoder::Purpose::screenshot)) {
            if (screenshot->error.empty()) {
                replay_library.attach(std::move(screenshot->tag), std::move(screenshot->png));
            } else {
                std::cerr << "Local PB screenshot: " << screenshot->error << '\n';
                score_notice = "Replay saved; optional screenshot could not be saved";
            }
        }
        // Separate GTK windows and screenshot runs cannot show the SDL layer:
        // they get one bounded PNG of the still pose instead of a live scene.
        const bool backdrop_live = menu && menu->supports_backdrop() && opt.menu_smoke.empty();
        const bool backdrop_still = menu_reduced_motion || !backdrop_live;
        // An unfocused window holds the current shot rather than animating.
        const double backdrop_dt = focused ? std::chrono::duration<double>(now - backdrop_clock).count() : 0;
        backdrop_clock = now;
        bool backdrop_drawn = false;
        if (backdrop && !renderer) {
            backdrop->poll(!download.valid());
            if (draw_frame) backdrop_drawn = backdrop->draw(width, height, backdrop_dt, backdrop_still);
        }
        if (!renderer && !backdrop_drawn && draw_frame) {
            gl.Viewport(0, 0, width, height);
            gl.ClearColor(.03f, .04f, .06f, 1);
            gl.Clear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
        }
        // Tell the menu what it is drawn over: the home tour (once per map,
        // then fade cuts), or the paused gameplay map. "native" waits for the
        // frame to be presented; a PNG is read back from this frame and sent
        // once the encoder has it, if the menu still shows that map.
        std::string backdrop_call;
        bool backdrop_log = false;
        if (menu && menu_ready && width > 0 && height > 0) try {
                auto call = [](const std::string &source, const std::string &id) {
                    return "window.bunnyhopNativeBackdrop?.(" + nlohmann::json(source).dump() + ","
                           + nlohmann::json(id).dump() + ")";
                };
                const bool pause_scene = renderer && gameplay_backdrop_due && menu->visible();
                const bool home_scene = !renderer && backdrop_drawn && backdrop_shown != backdrop->map();
                if (pause_scene || home_scene) {
                    if (pause_scene) {
                        gameplay_backdrop_due = false;
                        backdrop_shown = map_id;
                    } else {
                        backdrop_shown = backdrop->map();
                        backdrop_cut = false;
                    }
                    backdrop_source = backdrop_live ? "native" : "png";
                    if (backdrop_live) {
                        backdrop_call = call("native", backdrop_shown);
                        backdrop_log = true;
                    } else {
                        const auto purpose = native::StillEncoder::Purpose::backdrop;
                        still_encoder.submit(purpose, native::read_backbuffer(gl, width, height), backdrop_shown);
                    }
                } else if (!renderer && backdrop_drawn && backdrop_live
                           && backdrop->cut(backdrop_still) != backdrop_cut) {
                    backdrop_cut = !backdrop_cut;
                    backdrop_call = call(backdrop_cut ? "cut" : "native", backdrop_shown);
                } else if (!renderer && backdrop && backdrop->status() == native::MenuBackdrop::Status::failed
                           && backdrop_failed != backdrop->map()) {
                    backdrop_failed = backdrop->map();
                    std::cerr << "Menu backdrop " << backdrop_failed << ": " << backdrop->error() << '\n';
                    backdrop_call = call("none", backdrop_failed);
                }
                if (backdrop_call.empty()) {
                    if (auto still = still_encoder.take(native::StillEncoder::Purpose::backdrop)) {
                        if (!still->error.empty()) throw std::runtime_error(still->error);
                        // A still that finished after the menu closed or moved to another map is stale.
                        if (menu->visible() && backdrop_source == "png" && still->tag == backdrop_shown) {
                            // The menu takes the data URI. Only the screenshot test needs the separate PNG.
                            if (!opt.menu_smoke.empty()) backdrop_png = std::move(still->png);
                            backdrop_call = call(still->data_uri, still->tag);
                            backdrop_log = true;
                        }
                    }
                }
            } catch (const std::exception &e) {
                std::cerr << "Menu backdrop: " << e.what() << '\n';
            }
        video_smoke.frame(running);
        ++frame;
        ++title_frames;
        if (simulation_active && !viewer.active) input.frame();
        audio.set_music_scene(bool(core) && (!menu || !menu->visible()));
        constexpr SDL_WindowFlags out_of_sight = SDL_WINDOW_MINIMIZED | SDL_WINDOW_HIDDEN | SDL_WINDOW_OCCLUDED;
        audio.window(focused, SDL_GetWindowFlags(window.get()) & out_of_sight);
        audio.pump();  // advances the music playlist; decoding cannot run on the audio thread
        if (opt.frames && renderer && !opt.screenshot.empty()
            && (curr.tick >= opt.frames || (viewer.active && viewer.paused && curr.tick >= viewer.session.range.to))) {
            renderer->screenshot(opt.screenshot, width, height);
        }
        display_tryout.draw(hud, width, height, SDL_GetTicksNS());
        // Scripted runs and smoke modes fail on the first one.
        const bool strict_graphics = opt.frames || !opt.runtime_smoke.empty();
        if (gl_error_check.due(strict_graphics)) {
            const GLenum gl_error = gl.GetError();
            const auto action = graphics_failures.gl(gl_error, SDL_GetTicksNS());
            if (action == native::GraphicsFailures::Action::stop || (strict_graphics && gl_error != GL_NO_ERROR))
                throw std::runtime_error("OpenGL error " + std::to_string(gl_error));
            if (action == native::GraphicsFailures::Action::report)
                std::cerr << "OpenGL error " << gl_error << "; carrying on\n";
        }
        const uint64_t swap_start_ns = SDL_GetTicksNS();
        frame_diagnostics.mark(native::FrameDiagnostics::kRender, swap_start_ns);
        bool swapped = true;
        if (low_latency.active())
            low_latency.present(prefs.vsync);
        else if (draw_frame)
            swapped = SDL_GL_SwapWindow(window.get());
        const uint64_t swap_end_ns = SDL_GetTicksNS();
        // Right after a display mode switch a failed swap means the mode doesn't show: windowed instead (below).
        if (!display_guard.checking()) {
            const auto action = graphics_failures.swap(swapped, swap_end_ns);
            if (action == native::GraphicsFailures::Action::stop || (strict_graphics && !swapped))
                throw std::runtime_error(std::string("Swapping framebuffer failed: ") + SDL_GetError());
            if (action == native::GraphicsFailures::Action::report)
                std::cerr << "Swapping framebuffer failed: " << SDL_GetError() << "; carrying on\n";
        }
        frame_diagnostics.mark(native::FrameDiagnostics::kSwap, swap_end_ns);
        window_controller.settle(swap_end_ns);
        const bool window_visible = focused && native::window_can_show(window.get());
        switch (display_guard.after_swap(
                preferences, swap_end_ns, swap_end_ns - swap_start_ns, window_visible, swapped, display_tryout.active()
        )) {
            case native::DisplayOutcome::windowed:
                json_writer.write(cache / "settings.json", preferences);
                apply_preferences();
                menu_state.settings_changed();
                toast(display_guard.notice(), display_notice_ms);
                break;
            case native::DisplayOutcome::revert_trial:
                display_tryout.revert();
                break;
            case native::DisplayOutcome::none:
                break;
        }
        if (draw_frame) frame_pacer.after_swap(gl, prefs.limit_queued_frames && !opt.frames);
        frame_diagnostics.mark(native::FrameDiagnostics::kGpuWait, SDL_GetTicksNS());
        sky_library.frame(menu && menu->visible());
        if (renderer) renderer->use_sky(sky_library.current_id(), sky_library.current());
        // Answers from file dialogs and the watched Custom CSS file.
        if (menu && menu_ready) {
            for (const auto &script : menu_files.poll())
                menu->evaluate_js(script);
            for (const auto &script : pending_uploads.poll())
                menu->evaluate_js(script);
        }
        // State first: the menu accepts a backdrop only for its current or
        // requested map, so it must already know a newly loaded map. Scripts
        // run in the order they are queued.
        if (menu && menu_ready && now - activity_time >= std::chrono::seconds(1) && !opt.frames
            && opt.runtime_smoke.empty()) {
            menu->evaluate_js(
                    "window.bunnyhopNativeMenu?.onActivity?.(" + activity.sample(activity_active).dump() + ")"
            );
            activity_time = now;
        }
        if (menu && menu_ready && (menu->visible() || !room.id.empty())
            && (now - ui_time >= std::chrono::milliseconds(200) || menu_state.needs_full(menu->visible())
                || !backdrop_call.empty()
                || (!opt.menu_smoke.empty() && (renderer || opt.menu_home_smoke) && !download.valid()
                    && !smoke_requested))) {
            const bool visible = menu->visible();
            const bool full = menu_state.needs_full(visible);
            nlohmann::json state;
            if (visible || full) {
                std::string progress;
                nlohmann::json progress_detail;
                {
                    std::lock_guard lock(progress_mutex);
                    progress = loading;
                    progress_detail = load_progress;
                }
                // The game window, as the web reports its page: logical size plus pixel density.
                int window_w = 0, window_h = 0;
                SDL_GetWindowSize(window.get(), &window_w, &window_h);
                const nlohmann::json client_info = {
                        {"version", identity.value("version", std::string("local"))},
                        {"build", identity.value("build", std::string("bunnyhop-native/local"))},
                        {"gpu", gpu_renderer},
                        {"viewport", {window_w, window_h}},
                        {"dpr", std::round(SDL_GetWindowPixelDensity(window.get()) * 100) / 100}
                };
                state = {
                        {"capabilities", native::native_capabilities()},
                        {"engine", "native"},
                        {"renderer", "opengl"},
                        {"client", client_info},
                        {"map", map_id},
                        {"loading", progress},
                        {"loadProgress", progress_detail},
                        {"error", error},
                        {"sensitivity", input.sensitivity},
                        {"paused", !captured},
                        {"recordingPath", recorder.path},
                        {"player",
                         {{"map", map_id},
                          {"style", viewer.active ? viewer.session.info.value("style", active_style) : active_style},
                          {"track", viewer.active ? viewer.session.info.value("track", active_track) : active_track},
                          {"mode",
                           viewer.active                              ? "replay"
                           : !room.id.empty()                         ? "multiplayer"
                           : !gauntlet_id.empty()                     ? "gauntlet"
                           : (practice.active || tutorial_practice()) ? "practice"
                                                                      : "solo"},
                          {"practice", practice.active || map_id == native::TutorialRunner::map_id}}},
                        {"practice",
                         practice.state(
                                 practice_reason(),
                                 third_person && !viewer.active && !room.spectator_target,
                                 prefs.practice_keep_velocity
                         )},
                        {"gauntlet",
                         {{"id", gauntlet_id.empty() ? nlohmann::json(nullptr) : nlohmann::json(gauntlet_id)},
                          {"map", gauntlet_map.empty() ? nlohmann::json(nullptr) : nlohmann::json(gauntlet_map)}}},
                        {"style", selected_style},
                        {"track", active_track},
                        {"room",
                         {{"id", room.id},
                          {"map", room.map},
                          {"spectating", spectator.has_value()},
                          {"target", spectator ? nlohmann::json(*spectator) : nlohmann::json(nullptr)},
                          {"raceFrozen", room_modes.frozen()}}},
                        {"tutorial",
                         tutorial_runner.lesson ? tutorial_runner.lesson->stateJSON()
                                                : nlohmann::
                                                          json{{"active", false},
                                                               {"lesson", "jump"},
                                                               {"completed", tutorial_runner.completed}}},
                        {"playback", viewer.state(curr.tick, run_state.seconds, dt)},
                        {"ghost",
                         {{"enabled", ghosts.enabled},
                          {"id", ghosts.id},
                          {"name",
                           ghosts.info.is_object() ? ghosts.info.value("player", std::string("Ghost")) : "Ghost"}}},
                        {"replayCompare", replay_compare.state()},
                        {"displays", display_catalog.json()},
                        {"lowLatency",
                         {{"dxgi", low_latency_support.dxgi},
                          {"reflex", low_latency_support.reflex},
                          {"antiLag", low_latency_support.anti_lag},
                          {"active", low_latency.technique()}}},
                        {"surfaceTools", renderer ? renderer->surface_tools_state() : nlohmann::json(nullptr)},
                        {"graphicsLimits", renderer ? renderer->graphics_limits() : nlohmann::json(nullptr)},
                        {"skies", sky_library.state()},
                        {"runGeneration", heartbeat.generation},
                        {"timer",
                         {{"status", run_state.status},
                          {"seconds", run_state.seconds},
                          {"timeMs", native::score_ms(run_state.seconds)},
                          {"jumps", run_state.jumps},
                          {"strafes", run_state.strafes},
                          {"sync", run_state.sync_percent}}},
                        {"videoExport", video_state()},
                        {"music", audio.music_state()},
                        {"audio", audio.status()},
                        {"discord",
                         {{"state", discord_allowed ? discord.state : "disabled"}, {"message", discord.message}}},
                        {"backdrop",
                         backdrop ? backdrop->state(backdrop_source)
                                  : nlohmann::json{
                                            {"status", "idle"},
                                            {"map", ""},
                                            {"renderer", "native-bsp"},
                                            {"kind", "tour"},
                                            {"shots", 0},
                                            {"source", ""},
                                            {"error", ""}
                                    }}
                };
                native::render_playback_state(state, replay_compare, viewer.session.range.tick_interval, curr);
                state["ghostGeneration"] = race_ghost_imports.generation();
                state["ghosts"] = ghosts.report(map_id);
                const auto &m = mouse_diagnostics.last;
                const int sdl_version = SDL_GetVersion();
                const nlohmann::json mouse_state = {
                        {"active", mouse_diagnostics.active},
                        {"backend", input_backend.name()},
                        {"timestampKind", input_backend.timestamp_kind()},
                        {"fallbackReason", input_backend.fallback_reason()},
                        {"motionRateHz", m.motion_rate_hz},
                        {"timestampJitterMs", m.timestamp_jitter_ms},
                        {"repeatedStamps", m.repeated_stamps},
                        {"reversedStamps", m.reversed_stamps},
                        {"droppedReports", input_backend.dropped()},
                        {"seconds", m.seconds},
                        {"eventsPerSecond", m.events_per_second},
                        {"events", m.events},
                        {"peakBurst", m.peak_burst},
                        {"averageAgeMs", m.average_age_ms},
                        {"maxAgeMs", m.max_age_ms},
                        {"maxPumpMs", m.max_pump_ms},
                        {"relative", SDL_GetWindowRelativeMouseMode(window.get())},
                        {"systemScaling", SDL_GetHintBoolean(SDL_HINT_MOUSE_RELATIVE_SYSTEM_SCALE, false)},
                        {"sdl",
                         std::to_string(SDL_VERSIONNUM_MAJOR(sdl_version)) + "."
                                 + std::to_string(SDL_VERSIONNUM_MINOR(sdl_version)) + "."
                                 + std::to_string(SDL_VERSIONNUM_MICRO(sdl_version))}
                };
                auto diagnostics_state = mouse_state;
                const auto &stamps = input_timeline.stamps();
                diagnostics_state.update(native::diagnostics_json(frame_diagnostics, stamps, input_timeline.timed()));
                const std::string diagnostics_event =
                        "new CustomEvent('bunnyhop:mouse-diagnostics',{detail:" + diagnostics_state.dump() + "})";
                menu->evaluate_js("window.dispatchEvent(" + diagnostics_event + ")");
                if (automatic_updates) updater.poll_schedule(SDL_GetTicksNS());
                if (const auto update_script = updater.state_script()) menu->evaluate_js(*update_script);
                {  // Settings -> Game data
                    std::optional<std::string> picked;
                    std::string pick_error;
                    bool picking = false;
                    {
                        std::lock_guard lock(data_picker.m);
                        picking = data_picker.open;
                        if (data_picker.done) {
                            data_picker.done = false;
                            picked = std::move(data_picker.result);
                            data_picker.result.reset();
                            pick_error = std::move(data_picker.error);
                            data_picker.error.clear();
                        }
                    }
                    if (picked)
                        data_choice = data_location::choose(data_location::from_utf8(*picked), cache, default_root);
                    else if (!pick_error.empty())
                        data_notice = "Folder picker: " + pick_error;
                    nlohmann::json data_state = {
                            {"path", data_location::utf8(cache)},
                            {"defaultPath", data_location::utf8(default_root)},
                            {"isDefault", data_location::same(cache, default_root)},
                            {"configured", data_location::utf8(location.active)},
                            {"unavailable", data_unavailable},
                            {"pending",
                             location.pending ? nlohmann::json(data_location::utf8(*location.pending))
                                              : nlohmann::json(nullptr)},
                            {"picking", picking},
                            {"notice", data_notice},
                            {"choice",
                             data_choice ? nlohmann::
                                                   json{{"path", data_location::utf8(data_choice->target)},
                                                        {"problem", data_choice->problem}}
                                         : nlohmann::json(nullptr)}
                    };
                    const auto encoded_data = data_state.dump(-1, ' ', false, nlohmann::json::error_handler_t::replace);
                    if (encoded_data != last_data_state) {
                        menu->evaluate_js(
                                "window.dispatchEvent(new CustomEvent('bunnyhop:data-folder',{detail:" + encoded_data
                                + "}))"
                        );
                        last_data_state = encoded_data;
                    }
                }
            } else {
                state = room_menu_state.update(
                        {.map = map_id,
                         .selected_style = selected_style,
                         .active_style = active_style,
                         .room_id = room.id,
                         .room_map = room.map,
                         .track = active_track,
                         .generation = heartbeat.generation,
                         .target = spectator,
                         .loading = download.valid(),
                         .practice = practice.active,
                         .frozen = room_modes.frozen()}
                );
            }
            if (!state.is_null()) {
                state["bonusTracks"] = bonus_tracks;
                state["startPoint"] = start_points.has(map_id, active_track);
                state["stages"] = stage_zones;
                const auto script = menu_state.publish(std::move(state), visible, preferences, replay_list);
                if (!script.empty()) menu->evaluate_js(script);
            }
            ui_time = now;
        }
        if (!backdrop_call.empty()) {
            menu->evaluate_js(backdrop_call);
            if (backdrop_log)
                std::cout << "Native menu backdrop: " << backdrop_source << " " << backdrop_shown
                          << " (live=" << backdrop_live << ")" << std::endl;
        }
        frame_diagnostics.mark(native::FrameDiagnostics::kMenu, SDL_GetTicksNS());
        menu_smoke.frame(now, started);
        if (budget_script) {
            static const std::string no_map;
            const bool map_up = core && !download.valid() && !map_preparing;
            budget_script->frame({menu.get(), window.get(), menu_ready, map_up ? map_id : no_map, running, open_menu});
        }
        const double elapsed = std::chrono::duration<double>(now - title_time).count();
        if (elapsed >= .5) {
            display_fps = title_frames / elapsed;
            char title[320];
            std::snprintf(
                    title,
                    sizeof(title),
                    "%s | %s | %.0f FPS | %.1f u/s | %.2fs | %s | Esc menu | R restart",
                    native::app_name,
                    map_id.c_str(),
                    title_frames / elapsed,
                    std::hypot(curr.velocity[0], curr.velocity[1]),
                    run_state.seconds,
                    captured ? "SDL raw input" : "paused"
            );
            SDL_SetWindowTitle(window.get(), title);
            title_time = now;
            title_frames = 0;
        }
        if (opt.frames && renderer
            && (curr.tick >= opt.frames || (viewer.active && viewer.paused && curr.tick >= viewer.session.range.to))) {
            running = false;
        }
        frame_diagnostics.mark(native::FrameDiagnostics::kOther, SDL_GetTicksNS());
        graphics_menu_pacer.preparing_map = map_preparing;
        graphics_menu_pacer.background = !window_on_screen && room.id.empty();
        graphics_menu_pacer.menu_in_own_window = menu && menu->own_window();
        graphics_menu_pacer.frame(
                bool(core),
                backdrop_drawn && !backdrop_still,
                focused,
                download.valid(),
                bool(opt.frames),
                captured,
                viewer.active && simulation_active,
                menu && menu->visible(),
                std::chrono::duration<double>(Clock::now() - frame_started).count(),
                SDL_DelayNS,
                SDL_DelayPrecise
        );
        frame_log.changed.presentation |= presentation != low_latency.technique() || vsync != prefs.vsync
                                          || latency_mode != native::low_latency_mode(prefs.low_latency_mode);
        frame_diagnostics.mark(native::FrameDiagnostics::kSleep, SDL_GetTicksNS());
    }
    frame_log.close_frame(frame_diagnostics, SDL_GetTicksNS(), recorder.diagnostics.running());
    frame_log.finish();
    if (renderer) paint_store.flush(renderer->paint_marks(), json_writer);
    save_window();
    if (!opt.frames && opt.runtime_smoke.empty()) {
        run_history.persist(json_writer, cache, activity, double(SDL_GetTicksNS()) / run_second_ns, true);
    }
    frame_pacer.release(gl);
    if (core) bh_record_end(core.get());
    capture(false);
    std::cout << "Rendered " << frame << " frames; simulation tick " << curr.tick << "; position " << curr.position[0]
              << ' ' << curr.position[1] << ' ' << curr.position[2]
              << (renderer ? "; exposure " + std::to_string(renderer->exposure()) : std::string()) << '\n';
    return viewer.failed || (!opt.menu_smoke.empty() && !smoke_pass) ? 1 : 0;
}
}  // namespace

int main(int argc, char **argv) {
    native::configure_allocator();
    native::console::connect(argc, argv);
    if (const auto plan = native::update_helper::plan_argument(argc, argv)) return native::update_helper::run(*plan);
    if (const auto spec = native::video_worker::argument(argc, argv)) return native::video_worker::run(*spec);
#ifdef BUNNYHOP_UPDATE_TEST_HOOKS
    if (argc == 3 && std::string(argv[1]) == "--update-smoke")
        return native::updates::run_smoke(native::data_location::from_utf8(argv[2]));
#endif
    native::log::Session log_session;
    native::log::install_crash_notes();
    native::log::capture_sdl_output();
    bool interactive_errors = true;
    // Scripted checks must also exit on failure without a modal alert. Inspect
    // flags before parsing so malformed smoke invocations cannot wait for input.
    for (int i = 1; i < argc; ++i)
        if (std::string(argv[i]) == "--hidden" || std::string(argv[i]) == "--menu-smoke"
            || std::string(argv[i]) == "--menu-home-smoke" || std::string(argv[i]) == "--runtime-smoke"
            || std::string(argv[i]) == "--budget-script")
            interactive_errors = false;
    try {
        native::Options opt = native::options(argc, argv);
        if (opt.help) {
            native::print_help(std::cout);
            return 0;
        }
        const int code = run(opt);
        if (relaunch_requested && !native::relaunch(native::executable_path()))
            std::cerr << "Bunnyhop native: could not restart; start the game again to move your data\n";
        if (update_plan && !native::updates::start_helper(native::executable_path(), *update_plan))
            std::cerr << "Bunnyhop native: could not start the update; update again from Settings -> Updates\n";
        return code;
    } catch (const std::exception &error) {
        std::cerr << "Bunnyhop native: " << error.what() << '\n';
        if (interactive_errors) native::open_log_in_default_folder();
        if (interactive_errors) SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, native::app_name, error.what(), nullptr);
        return 1;
    }
}
