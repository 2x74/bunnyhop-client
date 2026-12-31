#include "tas_play.hpp"
#include <cassert>

namespace {
constexpr uint64_t tick_ns = 10'000'000;
constexpr uint64_t second_ns = 1'000'000'000;
using Clock = native::TasClock;

void test_frames(unsigned fps) {
    native::InputScheduler scheduler;
    Clock clock;
    scheduler.reset(0);
    unsigned ticks = 0, samples = 0;
    uint64_t now = 0;
    assert(clock.timescale(.3) == "Speed 0.3x.");
    for (unsigned i = 1; i <= fps; ++i) {
        now = second_ns * i / fps;
        samples += clock.frame(scheduler, now, tick_ns, {}, {}).samples;
        while (scheduler.due(tick_ns)) {
            ++ticks;
            scheduler.consume(tick_ns);
        }
    }
    assert(ticks == 30 && samples == 100);
    clock.key("tasPause", false);
    for (unsigned i = 1; i <= fps; ++i) {
        now = second_ns + second_ns * i / fps;
        auto frame = clock.frame(scheduler, now, tick_ns, {}, {});
        assert(!scheduler.due(tick_ns));
        assert(frame.rate == 0);
        samples += frame.samples;
    }
    assert(clock.state() == "Paused" && samples == 200);
    clock.key("tasStep", false);
    unsigned steps = 0;
    for (unsigned i = 1; i <= fps; ++i) {
        now = second_ns * 2 + second_ns * i / fps;
        const auto frame = clock.frame(scheduler, now, tick_ns, {.step = true}, {});
        if (frame.single) {
            ++steps;
            assert(scheduler.due(tick_ns));
            scheduler.consume(tick_ns);
        }
        assert(!scheduler.due(tick_ns));
    }
    assert(steps == 11);
    clock.key("tasBack", false);
    auto frame = clock.frame(scheduler, now, tick_ns, {}, Clock::Range{0, 41});
    assert(frame.seek == 40 && frame.released);
    clock.key("tasRewind", true);
    frame = clock.frame(scheduler, now += tick_ns, tick_ns, {.rewind = true}, Clock::Range{0, 40});
    assert(!frame.watch && !frame.seek);
    assert(clock.frame(scheduler, now += tick_ns, tick_ns, {}, {}).watch);
    clock.key("tasRewind", false);
    frame = clock.frame(scheduler, now += tick_ns, tick_ns, {.rewind = true}, Clock::Range{0, 40});
    assert(frame.seek == 39 && frame.rate == -1);
    frame = clock.frame(scheduler, now += tick_ns, tick_ns, {}, {});
    assert(frame.released && clock.state() == "Paused");
    clock.restart();
    assert(!clock.stopped() && clock.speed() == .3);
    clock.key("tasSlower", false);
    assert(clock.speed() == .25);
    clock.key("tasFaster", false);
    assert(clock.speed() == .5);
    for (int i = 0; i < 10; ++i)
        frame = clock.frame(scheduler, now += second_ns / 4, tick_ns, {.rewind = true}, Clock::Range{0, 4000});
    assert(frame.rate == -8);
    frame = clock.frame(scheduler, now += tick_ns, tick_ns, {}, {});
    assert(frame.released && frame.rate == .075);
}
}  // namespace

int main() {
    for (unsigned fps : {60, 144, 500})
        test_frames(fps);
    for (auto style : {"autohop", "legit", "scroll", "segmented", "slowmo", "autostrafe", "mobile", "TAS", "tas "})
        assert(!native::tas_playing(style, false, false, false));
    assert(!native::tas_playing("tas", true, false, false));
    assert(!native::tas_playing("tas", false, true, false));
    assert(!native::tas_playing("tas", false, false, true));
    native::BindTable binds;
    binds.rebuild({{"tasPause", {"KeyK", "Mouse3"}}, {"showTriggers", {"Mouse3"}}, {"forward", {"KeyK"}}});
    assert(!binds.is_bound("tasPause", "KeyK"));
    assert(binds.is_bound("tasPause", "Mouse3"));
    assert(binds.is_bound("showTriggers", "Mouse3"));
}
