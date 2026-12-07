#include "practice.hpp"
#include "practice_mode.hpp"
#include "resource_loading.hpp"
#include "hud_geometry.hpp"
#include "leave_hold.hpp"
#include "map_jobs.hpp"
#include "settings.hpp"
#include "track_style_switch.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <thread>
#include <mutex>
#include <iostream>
using namespace std::chrono_literals;

void test_practice_mode() {
    native::Practice practice;
    native::StartPoints points;
    BhState player{};
    player.grounded = 1;
    points.save("map", 0, player, 0, 0, true);
    points.save("map", 1, player, 0, 0, false);
    points.save("map", 2, player, 0, 0, true);
    points.save("other", 0, player, 0, 0, true);
    practice.retain({1, "autohop", "autohop", 0});
    practice.active = practice.noclip = true;
    unsigned enters = 0, restarts = 0;
    auto enter = [&](const std::string &) {
        assert(practice.mode);
        practice.active = true;
        ++enters;
    };
    auto restart = [&]() {
        assert(!practice.noclip && !practice.mode);
        assert(!points.get("map", 0) && !points.get("map", 2));
        assert(points.get("map", 1) && points.get("other", 0));
        assert(practice.checkpoints.size() == 1);
        practice.restart();
        ++restarts;
    };
    using Mode = native::PracticeMode;
    assert(Mode::apply(practice, points, "map", false, enter, restart) == Mode::Change::cleared_spawns);
    assert(!practice.active && !practice.mode && !practice.noclip);
    assert(Mode::apply(practice, points, "map", false, enter, restart) == Mode::Change::off);
    practice.restart();
    assert(!practice.active && restarts == 2);
    assert(Mode::apply(practice, points, "map", true, enter, restart) == Mode::Change::on);
    assert(Mode::apply(practice, points, "map", true, enter, restart) == Mode::Change::unchanged);
    assert(enters == 1 && practice.active);
    assert(Mode::apply(practice, points, "map", std::nullopt, enter, restart) == Mode::Change::off);
    assert(Mode::apply(practice, points, "map", std::nullopt, enter, restart) == Mode::Change::on);
    assert(enters == 2 && practice.mode);
}

struct LoadingLifetime {
    int &alive;

    explicit LoadingLifetime(int &value) : alive(value) { ++alive; }

    ~LoadingLifetime() { --alive; }
};

native::ResourceLoading loading_fixture(int &alive, bool fail) {
    LoadingLifetime lifetime(alive);
    co_yield "loaded";
    if (fail) throw std::runtime_error("resource failure");
}

void test_resource_loading() {
    int alive = 0;
    {
        auto loading = loading_fixture(alive, false);
        assert(alive == 0 && !loading.step() && alive == 1);
    }
    assert(alive == 0);
    auto loading = loading_fixture(alive, true);
    assert(!loading.step() && alive == 1);
    bool failed = false;
    try {
        loading.step();
    } catch (const std::runtime_error &failure) {
        failed = std::string(failure.what()) == "resource failure";
    }
    assert(failed && alive == 0);
}

// The core still flies after the key went off (no room to land): the player hears it once per stuck landing.
void test_infinite_flight_stuck_notice() {
    native::Practice practice;
    auto &flight = practice.infinite_flight;
    assert(!flight.toggle(nullptr));
    BhState flew{};
    flew.events = native::event_flight;
    const BhState walked{};
    assert(flight.observe(nullptr, flew) == native::InfiniteFlight::stuck_notice);
    assert(flight.flying() && flight.flew());
    assert(!flight.observe(nullptr, flew));
    assert(!flight.observe(nullptr, walked) && !flight.flying() && flight.flew());
    assert(flight.observe(nullptr, flew) == native::InfiniteFlight::stuck_notice);
    // Joining a room or a gauntlet clears practice, not the attempt: a start point set now is still a practice spawn.
    practice.clear(nullptr);
    assert(flight.flying() && flight.flew());
    practice.restart();
    assert(!flight.flying() && !flight.flew() && !flight.on());
}

// Landing in another track's start restarts there in that track's style (web session.ts switchTrackStyle).
void test_track_style_switch() {
    using Switch = native::TrackStyleSwitch;
    const std::vector<BhZone> zones = {
            {0, 1, 0, {100, -480, 0}, {140, -224, 300}},
            {1, 1, 0, {280, -480, 0}, {320, -224, 300}},
            {0, 0, 0, {540, -480, 0}, {580, -224, 300}},
    };
    BhRunState bonus{};
    bonus.in_start = 1;
    bonus.track = 1;
    BhState player{};
    player.position[0] = 150;
    player.position[1] = -300;
    player.position[2] = -5;
    const auto change = Switch::due(bonus, player, zones, "infinite", "infinite", false, 90);
    assert(change && change->track == 1 && change->toast == "Bonus 1, Normal");
    assert(change->at && change->at->position == (std::array<float, 3>{139, -300, 1}) && change->at->yaw == 90);
    assert(!change->at->practice);
    // Still flying through it, already in Normal, or out of the start: nothing.
    assert(!Switch::due(bonus, player, zones, "infinite", "infinite", true, 90));
    assert(!Switch::due(bonus, player, zones, "infinite", "autohop", false, 90));
    BhRunState left = bonus;
    left.in_start = 0;
    assert(!Switch::due(left, player, zones, "infinite", "infinite", false, 90));
    // Back in the main start after a bonus: the selected style again.
    BhRunState main = bonus;
    main.track = 0;
    player.position[0] = 560;
    const auto back = Switch::due(main, player, zones, "infinite", "autohop", false, 0);
    assert(back && back->track == 0 && back->toast == "Main track, Infinite");
}

// After a flight's landing tick (web flight-landing.ts landingBonusRestart): the timer armed in or running a bonus in
// another style restarts that bonus at its own restart point. The timer states are the ones the bhop_eazy and
// bhop_advi_wood_rg1 repros in flight_tests.rs pin.
void test_landing_bonus_restart() {
    using Switch = native::TrackStyleSwitch;
    const auto timer = [](uint32_t track, bool in_start, uint32_t status, uint32_t pending = 0) {
        BhRunState t{};
        t.track = track;
        t.in_start = in_start;
        t.status = status;
        t.pending_start = pending;
        return t;
    };
    // Bonus 1 started on the landing tick (the edge repro and the overlap), armed in its start (the airborne one).
    for (const auto &bonus : {timer(1, false, 1), timer(1, true, 0), timer(1, false, 0, 120)}) {
        const auto change = Switch::landing_bonus(bonus, "infinite", "infinite");
        assert(change && change->track == 1 && !change->at && change->toast == "Bonus 1, Normal");
    }
    const auto second = Switch::landing_bonus(timer(2, false, 1), "infinite", "infinite");
    assert(second && second->track == 2 && second->toast == "Bonus 2, Normal");
    assert(!Switch::landing_bonus(timer(0, true, 0), "infinite", "infinite"));   // the main start
    assert(!Switch::landing_bonus(timer(0, false, 1), "infinite", "infinite"));  // a main run
    assert(!Switch::landing_bonus(timer(1, false, 0), "infinite", "infinite"));  // idle outside every start
    assert(!Switch::landing_bonus(timer(1, false, 2), "infinite", "infinite"));  // a finished bonus
    assert(!Switch::landing_bonus(timer(1, true, 0), "autohop", "autohop"));     // already the bonus's style
}

int main() {
    test_resource_loading();
    test_practice_mode();
    test_infinite_flight_stuck_notice();
    test_track_style_switch();
    test_landing_bonus_restart();
    native::Practice p;
    assert(p.key_allowed("save", true));
    assert(!p.key_allowed("tele", true));
    assert(p.key_allowed("noclip", false));
    // A stray noclip key no longer ends a timed run (it used to stop the timer); Infinite's flight key still acts.
    assert(!p.key_allowed("noclip", true));
    assert(p.key_allowed("noclip", true, true));
    p.segment_status(2);
    assert(p.segment_label.view() == "Segmented · 2 loads");
    assert(p.key_allowed("tele", true));
    assert(p.key_allowed("next", true));
    assert(p.key_allowed("prev", true));
    assert(!p.key_allowed("noclip", true));
    p.segment_status(-1);
    p.menu_open = true;
    assert(p.key_allowed("tele", true));
    assert(p.key_allowed("noclip", true));
    p.menu_open = false;
    p.active = true;
    p.tool = "teleport";
    p.noclip = true;
    assert(p.key_allowed("next", true));
    assert(!native::practice_allows_event(p.active, "beat") && !native::practice_allows_event(p.active, "finish"));
    assert(native::practice_allows_event(p.active, "reset"));
    p.restart();
    assert(!p.active && !p.noclip && p.tool.empty());
    assert(native::practice_allows_event(p.active, "beat"));
    p.mode = p.active = true;
    p.restart();
    assert(p.active && !p.noclip);
    p.retain({1, "autohop", "autohop", 0});
    p.retain({2, "scroll", "scroll", 0});
    p.step(-1);
    assert(p.number() == 1);
    p.step(-1);
    assert(p.number() == 1);
    p.step(8);
    assert(p.number() == 2);
    assert(native::practice_unavailable(true, false, false, false).empty());
    assert(native::practice_unavailable(true, false, false, true) == "No practice during a gauntlet.");
    p = native::Practice{};
    assert(!p.active && !p.mode && !p.menu_open && p.checkpoints.empty());  // new map/replay
    const auto prefs = native::default_settings();
    assert(prefs["hudScale"] == 100 && prefs["practiceKeepVelocity"] == true);
    assert(prefs["binds"]["cpPrev"].empty() && prefs["binds"]["cpNext"].empty() && prefs["binds"]["mainMenu"].empty());
    for (float percent : {50.f, 100.f, 175.f}) {
        const native::HudGeometry g(1280, 720, percent);
        // 720 px tall holds 800 HUD units at most, so past 112.5% the HUD stops growing instead of overlapping.
        const float expected = std::min(.8f * percent / 100, 720.f / native::hud_min_height_units);
        assert(std::abs(g.scale - expected) < 1e-6f);
        assert(g.height >= native::hud_min_height_units - .001f && g.width >= native::hud_min_width_units - .001f);
        // The centre remains fixed; default bottom spacing and glyph/key gaps all scale together.
        assert(std::abs(g.width * .5f * g.scale - 640) < .001f);
        assert(std::abs((g.height - 154) * g.scale - (720 - 154 * g.scale)) < .001f);
        auto patch = native::patch_settings(prefs, {{"hudScale", int(percent)}});
        assert(patch["hudScale"] == int(percent));
    }
    for (double percent : {49., 176., 100.5}) {
        bool threw = false;
        try {
            native::patch_settings(prefs, {{"hudScale", percent}});
        } catch (...) {
            threw = true;
        }
        assert(threw);
    }
    native::LeaveHold hold;
    using R = native::LeaveHold::Result;
    assert(hold.press(0, false, true) == R::leave);
    assert(hold.press(100, true, true) == R::none);
    assert(hold.frame(699, true, false) == R::none && hold.progress(699) > .99f);
    assert(hold.frame(700, true, false) == R::leave);
    hold.press(1000, true, true);
    assert(hold.frame(1100, false, false) == R::tap && hold.progress(1100) < 0);
    hold.press(2000, true, true);
    assert(hold.frame(2700, true, true) == R::none && hold.progress(2700) < 0);
    assert(hold.press(3000, true, false) == R::ask);
    assert(hold.press(5001, true, false) == R::ask);
    assert(hold.press(6000, true, false) == R::leave);
    // Timed practice uses the same hold/wheel guard as a timed ranked run.
    p.active = p.mode = true;
    assert(native::leave_requires_confirmation(1, false));
    assert(!native::leave_requires_confirmation(0, false) && !native::leave_requires_confirmation(2, false)
           && !native::leave_requires_confirmation(1, true));
    native::LeaveHold practice_hold;
    assert(practice_hold.press(10000, native::leave_requires_confirmation(1, false), true) == R::none);
    assert(practice_hold.frame(10599, true, false) == R::none && practice_hold.frame(10600, true, false) == R::leave);
    assert(practice_hold.press(11000, native::leave_requires_confirmation(1, false), false) == R::ask);
    assert(practice_hold.press(13000, native::leave_requires_confirmation(1, false), false) == R::leave);
    // Leave while one worker owns the shared cache; its stale progress must never overwrite the new request.
    std::atomic_bool entered = false, old_stopped = false;
    std::mutex cache, progress;
    std::string status;
    {
        native::MapJobs<int> jobs;
        jobs.start([&](const std::atomic_bool &cancel) {
            std::lock_guard lock(cache);
            entered = true;
            while (!cancel)
                std::this_thread::yield();
            {
                std::lock_guard p(progress);
                if (!cancel) status = "stale";
            }
            old_stopped = true;
            throw std::runtime_error("cancelled");
            return 0;
        });
        while (!entered)
            std::this_thread::yield();
        jobs.cancel();
        assert(!jobs.valid());
        jobs.start([&](const std::atomic_bool &cancel) {
            std::lock_guard lock(cache);
            assert(!cancel);
            {
                std::lock_guard p(progress);
                status = "new map";
            }
            return 42;
        });
        assert(jobs.get() == 42);
        assert(old_stopped && status == "new map");
        jobs.poll();
        entered = false;
        old_stopped = false;
        jobs.start([&](const std::atomic_bool &cancel) {
            entered = true;
            while (!cancel)
                std::this_thread::yield();
            old_stopped = true;
            return 0;
        });
        while (!entered)
            std::this_thread::yield();  // destructor must cancel before joining
    }
    assert(old_stopped);
    std::cout << "Native runtime practice, HUD geometry, leave hold and worker lifecycle passed\n";
}
