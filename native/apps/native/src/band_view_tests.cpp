// The bands across the top of the screen: what they say, when, and in whose way they don't stand.
#include "band_view.hpp"
#include "kit_probe.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <cstdio>

namespace {
constexpr float frame_seconds = 1.f / 60;
constexpr int second = 60;

struct Screen {
    native::KitProbe probe;
    native::BandView view;
    native::BandContent room;
    float result = 0;
    float card = 0;
    double now = 100;

    Screen() {
        probe.step_seconds = frame_seconds;
        room.title.assign("Changing map to bhop_eazy in 5s\u2026");
        room.sub.assign("Tier 1");
    }

    void frames(int count, bool changing = false) {
        for (int i = 0; i < count; ++i) {
            now += frame_seconds;
            probe.clear();
            view.draw(probe, {1600, 900, 100, now, result, card}, changing ? &room : nullptr);
        }
    }

    const native::KitProbe::Label &label(std::string_view text) const {
        const auto *found = probe.find(text);
        assert(found);
        return *found;
    }
};

void test_the_room_band_comes_and_goes() {
    Screen screen;
    screen.frames(1);
    screen.frames(2, true);
    assert(screen.label("Changing map").opacity < 1);
    screen.frames(second, true);
    assert(screen.label("Changing map").opacity == 1 && screen.label("Tier 1").y > screen.label("Changing map").y);
    // The countdown moves on without the band moving.
    const float height = screen.label("Changing map").y;
    screen.room.title.assign("Changing map to bhop_eazy in 4s\u2026");
    screen.frames(1, true);
    assert(screen.label("in 4s").y == height && screen.label("in 4s").opacity == 1);
    screen.frames(4);
    assert(screen.probe.has("in 4s"));
    screen.frames(second / 2);
    assert(screen.probe.texts == 0);
}

void test_a_record_stays_six_seconds() {
    Screen screen;
    screen.frames(1);
    screen.view.announce(native::RecordKind::world, "New world record", "keyuu on bhop_eazy, 00:12.345");
    screen.frames(second);
    assert(screen.view.record_up() && screen.label("New world record").opacity == 1);
    assert(screen.label("keyuu on bhop_eazy").opacity == 1);
    screen.frames(4 * second);
    assert(screen.probe.has("New world record"));
    screen.frames(2 * second);
    assert(screen.probe.texts == 0 && !screen.view.record_up());
}

void test_a_record_waits_for_the_room_band() {
    Screen screen;
    screen.frames(second, true);
    screen.view.announce(native::RecordKind::server, "New server record", "keyuu on bhop_eazy, 00:12.345");
    screen.frames(second, true);
    assert(!screen.probe.has("New server record"));
    screen.frames(second);
    assert(screen.probe.has("New server record") && !screen.probe.has("Changing map"));
}

void test_a_record_keeps_clear_of_results() {
    Screen screen;
    screen.result = 200;
    screen.view.announce(native::RecordKind::world, "New world record", "keyuu on bhop_eazy, 00:12.345");
    screen.frames(second);
    assert(screen.label("New world record").y > 200);
    screen.result = 0;
    screen.card = 500;
    screen.frames(1);
    assert(screen.label("New world record").y < 40);
}

}  // namespace

int main() {
    test_the_room_band_comes_and_goes();
    test_a_record_stays_six_seconds();
    test_a_record_waits_for_the_room_band();
    test_a_record_keeps_clear_of_results();
    std::puts("band view tests passed");
}
