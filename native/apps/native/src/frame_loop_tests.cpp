// Frame-loop helpers: phase diagnostics, GPU frame pacing, off-thread settings writes and display defaults.
#include "diagnostics_report.hpp"
#include "display_defaults.hpp"
#include "frame_diagnostics.hpp"
#include "frame_pacing.hpp"
#include "gl_error_check.hpp"
#include "json_file_writer.hpp"
#include "recoverable_action.hpp"
#include "menu_state.hpp"
#include "menu_room_state.hpp"
#include "start_point.hpp"
#include "graphics_settings.hpp"
#include "idle_redraw.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <string>
#include <vector>

namespace {

constexpr uint64_t ms = 1'000'000;

bool close(double a, double b) {
    return std::abs(a - b) < 1e-6;
}

// 100 frames of 10 ms (pump 1, simulation 2, render 3, swap 4) and one 80 ms stall in render.
void test_frame_phases_and_stalls() {
    native::FrameDiagnostics diagnostics;
    native::TimedInput queue;
    uint64_t now = 1000 * ms;
    for (int frame = 0; frame <= 101; ++frame) {
        diagnostics.start_frame(now, true);
        const uint64_t render_ms = frame == 50 ? 73 : 3;
        now += 1 * ms;
        diagnostics.mark(native::FrameDiagnostics::kPump, now);
        now += 2 * ms;
        diagnostics.mark(native::FrameDiagnostics::kSimulation, now);
        diagnostics.input(queue);
        now += render_ms * ms;
        diagnostics.mark(native::FrameDiagnostics::kRender, now);
        now += 4 * ms;
        diagnostics.mark(native::FrameDiagnostics::kSwap, now);
    }
    diagnostics.start_frame(now, true);
    const auto &sample = diagnostics.last();
    assert(sample.seconds >= 1);
    assert(sample.stalls == 1);
    assert(close(sample.longest_stall_ms, 80));
    assert(close(sample.phases[native::FrameDiagnostics::kPump].p50_ms, 1));
    assert(close(sample.phases[native::FrameDiagnostics::kRender].p50_ms, 3));
    assert(close(sample.phases[native::FrameDiagnostics::kRender].max_ms, 73));
    assert(close(sample.frame.p50_ms, 10));
    char line[320];
    native::format_frame_line(sample, line, sizeof(line));
    assert(std::strstr(line, "stalls>50ms 1") != nullptr);
    const auto json = native::diagnostics_json(diagnostics, native::EventStamps{}, true);
    assert(json.at("frame").at("stallsOver50Ms") == 1);
    assert(json.at("frame").at("phases").at("render").at("maxMs").get<double>() > 72);
    assert(json.at("input").at("motionStamps").at("source") == "event");
}

void test_input_window_counts() {
    native::FrameDiagnostics diagnostics;
    native::TimedInput queue;
    // Counters from before the overlay was turned on don't count.
    queue.add_edge(1, "KeyA", true);
    uint64_t now = 1000 * ms;
    for (int frame = 0; frame < 120; ++frame) {
        diagnostics.start_frame(now, true);
        diagnostics.input(queue);
        if (frame % 10 == 0) {
            queue.add_edge(int64_t(now), "KeyD", frame % 20 == 0);
        }
        now += 10 * ms;
    }
    diagnostics.start_frame(now, true);
    assert(close(diagnostics.last().key_edges_per_second, 10));
}

void test_disabled_diagnostics_record_nothing() {
    native::FrameDiagnostics diagnostics;
    for (uint64_t now = 0; now < 3000 * ms; now += 10 * ms) {
        diagnostics.start_frame(now, false);
        diagnostics.mark(native::FrameDiagnostics::kPump, now + ms);
    }
    assert(diagnostics.last().frames == 0);
}

void test_game_cap_uses_precise_sleep_only_while_playing() {
    native::GraphicsMenuPacer pacer;
    pacer.game_limit = 1000;
    uint64_t ordinary = 0, precise = 0;
    const auto delay = [&](uint64_t ns) {
        ordinary += ns;
    };
    const auto precise_delay = [&](uint64_t ns) {
        precise += ns;
    };
    // The caller includes pump, menu, simulation and rendering in the spent time.
    pacer.frame(true, false, true, false, false, true, false, false, .0008, delay, precise_delay);
    assert(precise >= 199999 && precise <= 200001 && ordinary == 0);
    precise = 0;
    pacer.frame(true, false, true, false, false, true, false, false, .0011, delay, precise_delay);
    assert(precise == 0 && ordinary == 0);
    pacer.frame(true, false, false, false, false, false, false, false, 0, delay, precise_delay);
    assert(ordinary == 10000000 && precise == 0);
    ordinary = 0;
    pacer.limit = 30;
    pacer.frame(true, false, true, false, false, false, false, true, 0, delay, precise_delay);
    assert(ordinary > 33000000 && precise == 0);
    ordinary = 0;
    pacer.frame(true, false, true, false, true, true, false, false, 0, delay, precise_delay);
    assert(ordinary == 0 && precise == 0);
    pacer.game_limit = 0;
    pacer.frame(true, false, true, false, false, true, false, false, 0, delay, precise_delay);
    assert(ordinary == 0 && precise == 0);
    pacer.game_limit = 240;
    pacer.limit = 0;
    // A replay playing with its controls showing: not captured, but paced like play.
    pacer.frame(true, false, true, false, false, false, true, false, .001, delay, precise_delay);
    assert(ordinary == 0 && precise > 3166000 && precise < 3167000);
    precise = 0;
    // Unfocused, it idles like any other background frame.
    pacer.frame(true, false, false, false, false, false, true, false, .001, delay, precise_delay);
    assert(ordinary == 10000000 && precise == 0);
}

void test_the_loop_slows_down_behind_the_menu_and_in_the_background() {
    native::GraphicsMenuPacer pacer;
    pacer.limit = 240;
    pacer.background = true;
    const auto slept = [&](bool captured, bool menu_visible) {
        uint64_t total = 0;
        const auto delay = [&](uint64_t ns) {
            total += ns;
        };
        pacer.frame(true, false, captured, false, false, captured, false, menu_visible, 0, delay, delay);
        return total;
    };
    assert(slept(false, true) == 50'000'000);
    // GTK paints the menu's own window from this loop.
    pacer.menu_in_own_window = true;
    assert(slept(false, true) < 5'000'000);
    pacer.limit = 0;
    assert(slept(false, true) == 10'000'000);
    pacer.menu_in_own_window = false;
    pacer.background = false;
    assert(slept(false, true) == 16'000'000);
    assert(slept(false, false) == 10'000'000);
    // Behind the loading screen only; a map prepared while playing leaves the game's frames alone.
    pacer.preparing_map = true;
    pacer.game_limit = 0;
    assert(slept(false, true) == 1'000'000 && slept(true, false) == 0);
}

void test_an_idle_window_keeps_its_picture() {
    constexpr uint64_t second = 1'000'000'000;
    native::IdleRedraw redraw;
    native::IdleRedraw::View view{.width = 640, .height = 480};
    uint64_t now = second;
    const auto due = [&] {
        return redraw.due(view, now += 10 * ms);
    };
    assert(due() && due());
    // A menu over all of it: nothing to see, except once a second and when something reads the frame.
    view.covered = true;
    assert(!due() && !due());
    view.wanted = true;
    assert(due());
    view.wanted = false;
    assert(!due());
    now += second;
    assert(due() && !due());
    // Uncovered, the next frame is drawn even if nothing moves.
    view.covered = false;
    view.moving = false;
    assert(due() && !due());
    redraw.exposed();
    assert(due() && !due());
    view.width = 800;
    assert(due() && !due());
    view.moving = true;
    assert(due() && due());
    view.on_screen = false;
    assert(!due());
}

void test_gl_errors_are_checked_once_per_interval() {
    native::GlErrorCheck check;
    int checks = 0;
    for (uint32_t frame = 0; frame < 3 * native::GlErrorCheck::frames_between_checks; ++frame) {
        checks += check.due(false);
    }
    assert(checks == 3);
    assert(check.due(true) && check.due(true));
}

struct FakeGl {
    using Sync = int *;
    std::vector<int> fences;
    int created = 0;
    int deleted = 0;
    std::vector<int> waited;

    Sync FenceSync(unsigned, unsigned) {
        fences.push_back(++created);
        return &fences.back();
    }

    unsigned ClientWaitSync(Sync sync, unsigned, unsigned long long) {
        waited.push_back(*sync);
        return 0;
    }

    void DeleteSync(Sync) { ++deleted; }
};

// After swapping frame N, wait for the fence placed after frame N-1, then fence N.
void test_frame_pacer_waits_for_the_previous_frame() {
    FakeGl gl;
    gl.fences.reserve(16);
    native::FramePacer<FakeGl> pacer;
    pacer.after_swap(gl, true);
    assert(gl.waited.empty());
    pacer.after_swap(gl, true);
    pacer.after_swap(gl, true);
    assert((gl.waited == std::vector<int>{1, 2}));
    pacer.after_swap(gl, false);
    assert(gl.created == gl.deleted);
    pacer.after_swap(gl, false);
    assert(gl.created == gl.deleted);
}

void test_json_writer_writes_off_thread_and_keeps_the_newest() {
    const auto dir = std::filesystem::temp_directory_path() / "bunnyhop-json-writer-test";
    std::filesystem::remove_all(dir);
    std::filesystem::create_directories(dir);
    {
        native::JsonFileWriter writer;
        for (int i = 0; i < 50; ++i) {
            writer.write(dir / "settings.json", {{"value", i}});
        }
        writer.write(dir / "missing" / "deeper" / "file.json", {{"value", 1}});
        writer.flush();
        const auto error = writer.take_error();
        assert(error && error->find("file.json") != std::string::npos);
        assert(!writer.take_error());
        writer.write(dir / "last.json", {{"value", 7}});
    }
    {
        // Windows can't delete files that are still open, so the streams close before remove_all.
        std::ifstream settings(dir / "settings.json");
        assert(nlohmann::json::parse(settings).at("value") == 49);
        std::ifstream last(dir / "last.json");
        assert(nlohmann::json::parse(last).at("value") == 7);
    }
    std::filesystem::remove_all(dir);
}

void test_menu_slices() {
    native::MenuRoomState hidden_room;
    native::MenuRoomView room_view{"map", "autohop", "autohop", "room", "map", 0, 1, std::nullopt, false, false, false};
    const auto room_state = hidden_room.update(room_view);
    assert(room_state.is_object() && !room_state.contains("settings") && !room_state.contains("replays"));
    assert(hidden_room.update(room_view).is_null());
    room_view.target = 3;
    const auto spectating = hidden_room.update(room_view);
    assert(spectating.at("room").at("target") == 3);
    assert(hidden_room.update(room_view).is_null());
    native::MenuState publisher;
    const native::Json settings = {{"sensitivity", 3.0}};
    const native::Json replays = native::Json::array({{{"id", "one.bhr"}}});
    native::Json state = {
            {"map", "test"},
            {"style", "autohop"},
            {"track", 0},
            {"runGeneration", 2},
            {"loading", false},
            {"room", {{"id", "room"}}}
    };
    const auto full = publisher.publish(state, true, settings, replays);
    assert(full.find("\"settings\"") != std::string::npos && full.find("one.bhr") != std::string::npos);
    assert(publisher.publish(state, true, settings, replays).empty());
    publisher.settings_changed();
    assert(publisher.publish(state, true, settings, replays).empty());
    state["room"]["id"] = "changed";
    const auto room = publisher.publish(state, false, settings, replays);
    assert(room.find("changed") != std::string::npos && room.find("settings") == std::string::npos);
    assert(room.find("replays") == std::string::npos);
    publisher.settings_changed();
    auto changed_settings = settings;
    changed_settings["sensitivity"] = 4.0;
    assert(publisher.publish(state, false, changed_settings, replays).empty());
    assert(publisher.needs_full(true));
    const auto reopened = publisher.publish(state, true, changed_settings, replays);
    assert(reopened.find("sensitivity\":4.0") != std::string::npos);
    publisher.replays_changed();
    const auto changed_replays = native::Json::array({{{"id", "two.bhr"}}});
    const auto replay = publisher.publish(state, true, changed_settings, changed_replays);
    assert(replay.find("two.bhr") != std::string::npos && replay.find("settings") == std::string::npos);
    publisher.reset();
    assert(publisher.publish(state, false, changed_settings, changed_replays).find("settings") != std::string::npos);
}

void test_settings_recovery() {
    const auto directory = std::filesystem::temp_directory_path() / "bunnyhop-settings-recovery";
    std::filesystem::create_directories(directory);
    const auto file = directory / "settings.json";
    const native::Json saved = {
            {"futureOption", true},
            {"fov", "bad"},
            {"sensitivity", 3.5},
            {"binds", {{"jump", {"KeyJ"}}, {"futureAction", {"KeyK"}}, {"duck", {"Invalid"}}, {"forward", {"KeyZ"}}}}
    };
    native::save_settings(file, saved);
    const auto loaded = native::load_settings(file);
    assert(loaded.at("sensitivity") == 3.5);
    assert(loaded.at("fov") == 90);
    assert(loaded.at("binds").at("jump") == native::Json::array({"KeyJ"}));
    assert(loaded.at("binds").at("forward") == native::Json::array({"KeyZ"}));
    std::ifstream backup(directory / "settings.json.previous");
    assert(native::Json::parse(backup) == saved);
    backup.close();
    native::save_settings(file, loaded);
    std::ifstream still_saved(directory / "settings.json.previous");
    assert(native::Json::parse(still_saved) == saved);
    still_saved.close();
    {
        std::ofstream broken(file);
        broken << "{broken";
    }
    try {
        native::load_settings(file);
        assert(false);
    } catch (const std::exception &) {
        std::ifstream rejected(directory / "settings.json.previous");
        std::string text;
        rejected >> text;
        assert(text == "{broken");
    }
    int notices = 0;
    native::RecoverableAction action(
            [](const std::string &, bool = false, bool = false) { throw std::runtime_error("settings locked"); },
            [&](const char *) { ++notices; }
    );
    action("mute");
    native::RestartGuard guard;
    guard.press("restart", 100, true, true, false);
    const auto ready = guard.frame(5000, true, false);
    assert(ready);
    action(*ready, false, true);
    assert(notices == 2);
    std::filesystem::remove_all(directory);
}

void test_display_defaults() {
    const auto dir = std::filesystem::temp_directory_path() / "bunnyhop-display-defaults-test";
    std::filesystem::remove_all(dir);
    std::filesystem::create_directories(dir);
    auto fresh = native::initialize_data_directory(dir).settings;
    assert(std::filesystem::is_directory(dir / "replays"));
    assert(fresh.at("vsync") == false);
    assert(fresh.at("fpsLimit") == 1000);
    assert(fresh.at("limitQueuedFrames") == true);
    // An install that played before but never saved settings keeps the old display defaults.
    std::filesystem::create_directories(dir / "replays");
    auto existing = native::startup_settings(dir);
    assert(existing.at("vsync") == true);
    assert(existing.at("fpsLimit") == 0);
    // A saved file keeps its own values; one from before these keys existed keeps the old defaults.
    native::save_settings(dir / "settings.json", {{"sensitivity", 3.0}});
    auto old_file = native::startup_settings(dir);
    assert(old_file.at("vsync") == true);
    assert(old_file.at("fpsLimit") == 0);
    assert(old_file.at("sensitivity") == 3.0);
    native::save_settings(dir / "settings.json", {{"vsync", false}, {"fpsLimit", 240}});
    auto saved = native::startup_settings(dir);
    assert(saved.at("vsync") == false);
    assert(saved.at("fpsLimit") == 240);
    std::filesystem::remove_all(dir);
}

void test_settings_replace_has_no_missing_destination() {
#ifndef _WIN32
    const auto directory = std::filesystem::temp_directory_path() / "bunnyhop-atomic-settings-test";
    std::filesystem::remove_all(directory);
    std::filesystem::create_directories(directory);
    const auto file = directory / "settings.json";
    native::save_settings(file, {{"generation", 0}});
    std::atomic<bool> done = false;
    std::atomic<bool> failed = false;
    std::atomic<size_t> reads = 0;
    std::thread reader([&] {
        while (!done.load()) {
            try {
                std::ifstream input(file);
                const auto saved = nlohmann::json::parse(input);
                if (!saved.at("generation").is_number_integer()) failed = true;
            } catch (const std::exception &) {
                failed = true;
            }
            ++reads;
        }
    });
    while (reads.load() == 0)
        std::this_thread::yield();
    for (int generation = 1; generation <= 200; ++generation) {
        native::save_settings(file, {{"generation", generation}});
    }
    done = true;
    reader.join();
    assert(!failed.load());
    assert(!std::filesystem::exists(directory / "settings.json.previous"));
    std::filesystem::remove_all(directory);
#endif
}

}  // namespace

int main() {
    test_frame_phases_and_stalls();
    test_game_cap_uses_precise_sleep_only_while_playing();
    test_the_loop_slows_down_behind_the_menu_and_in_the_background();
    test_an_idle_window_keeps_its_picture();
    test_gl_errors_are_checked_once_per_interval();
    test_input_window_counts();
    test_disabled_diagnostics_record_nothing();
    test_frame_pacer_waits_for_the_previous_frame();
    test_json_writer_writes_off_thread_and_keeps_the_newest();
    test_menu_slices();
    test_settings_recovery();
    test_display_defaults();
    test_settings_replace_has_no_missing_destination();
    std::puts("frame loop: all tests passed");
    return 0;
}
