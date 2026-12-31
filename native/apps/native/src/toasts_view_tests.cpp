// The notices and the whisper as the game draws them: what a player can read, where, and for how long.
#include "toasts_view.hpp"
#include "kit_probe.hpp"
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <new>

namespace {
size_t allocations = 0;
}  // namespace

void *operator new(size_t size) {
    ++allocations;
    if (void *memory = std::malloc(size ? size : 1)) return memory;
    throw std::bad_alloc();
}

void operator delete(void *memory) noexcept {
    std::free(memory);
}

void operator delete(void *memory, size_t) noexcept {
    std::free(memory);
}

namespace {
constexpr float frame_seconds = 1.f / 60;
constexpr int second = 60;

struct Screen {
    native::KitProbe probe;
    native::Toasts toasts;
    native::ToastsView view;
    float result = 0;
    float card = 0;
    double now = 100;

    Screen() { probe.step_seconds = frame_seconds; }

    void say(std::string_view text, double seconds = 3, native::ToastTone tone = native::ToastTone::notice) {
        toasts.push(text, now, seconds, tone);
    }

    void frames(int count = 1) {
        for (int i = 0; i < count; ++i) {
            now += frame_seconds;
            probe.clear();
            view.draw(probe, {1600, 900, 100, now, result, card}, toasts);
        }
    }

    const native::KitProbe::Label &label(std::string_view text) const {
        const auto *found = probe.find(text);
        assert(found);
        return *found;
    }
};

void test_a_notice_hops_in_and_leaves() {
    Screen screen;
    screen.say("Your saved run was uploaded.");
    screen.frames(2);
    assert(screen.label("uploaded").opacity > 0 && screen.label("uploaded").opacity < 1);
    screen.frames(second / 2);
    const auto &there = screen.label("uploaded");
    // 22% down the screen, as on the website.
    assert(there.opacity == 1 && there.y > 900 * .22f && there.y < 900 * .22f + 40);
    screen.frames(2 * second);
    assert(screen.label("uploaded").opacity == 1);
    screen.frames(second);
    assert(!screen.probe.has("uploaded"));
}

void test_a_newer_notice_takes_over() {
    Screen screen;
    screen.say("Type !cp to use checkpoints and noclip during a run.", 20);
    screen.frames(2 * second);
    screen.say("You're stuck in a wall.", 20);
    screen.frames(second);
    // The older one had its second; it goes and the new one stands in its place.
    assert(!screen.probe.has("checkpoints") && screen.probe.has("stuck"));
    screen.say("The replay could not be saved.", 20, native::ToastTone::error);
    screen.frames(second);
    screen.say("No checkpoint yet.", 20);
    screen.frames(second / 2);
    // An error stays its time, under the newer notice.
    assert(screen.probe.has("!") && screen.label("could not").y > screen.label("No checkpoint").y);
}

void test_repeats_are_counted_once() {
    Screen screen;
    for (int i = 0; i < 3; ++i) {
        screen.say("No checkpoint yet.");
        screen.frames(second / 2);
    }
    assert(screen.toasts.count == 1 && screen.probe.has("×3"));
    screen.frames(second * 2);
    assert(screen.probe.has("No checkpoint yet."));
}

void test_a_whisper_replaces_the_last_one() {
    Screen screen;
    screen.say("Checkpoint 1 saved", 3, native::ToastTone::whisper);
    screen.frames(second / 2);
    assert(screen.label("Checkpoint 1 saved").opacity == 1 && screen.probe.shapes == 0);
    screen.say("Checkpoint 2 saved", 3, native::ToastTone::whisper);
    screen.frames();
    assert(!screen.probe.has("Checkpoint 1") && screen.probe.has("Checkpoint 2 saved"));
    screen.frames(2 * second + second / 2);
    assert(screen.probe.texts == 0);
}

void test_notices_keep_clear_of_what_is_up() {
    Screen screen;
    screen.say("Your saved run was uploaded.", 30);
    screen.card = 500;
    screen.say("First person", 30, native::ToastTone::whisper);
    screen.frames(second);
    // Above the end card; the whisper is under it.
    assert(screen.label("uploaded").y < 900 * .1f && screen.label("First person").y > 500);
    screen.result = 300;
    screen.say("First person", 30, native::ToastTone::whisper);
    screen.frames(second);
    assert(screen.label("uploaded").y > 500 && screen.label("First person").y > screen.label("uploaded").y + 20);
}

void test_long_text_wraps() {
    Screen screen;
    screen.say(
            "Hold jump does nothing in this style because it has no autohop, so press jump again for each hop "
            "that you want to make on the way."
    );
    screen.frames(second);
    assert(screen.probe.texts >= 2);
    for (size_t i = 1; i < screen.probe.texts; ++i)
        assert(screen.probe.labels[i].y > screen.probe.labels[i - 1].y);
}

void test_reduced_motion_only_fades() {
    Screen screen;
    screen.probe.preference.reduced = true;
    screen.say("The replay could not be saved.", 3, native::ToastTone::error);
    screen.frames();
    const float x = screen.label("could not").x, y = screen.label("could not").y;
    for (int i = 0; i < second; ++i) {
        screen.frames();
        assert(screen.label("could not").x == x && screen.label("could not").y == y);
    }
}

void test_no_memory_is_taken_while_they_stand() {
    Screen screen;
    screen.say("Your saved run was uploaded.", 30);
    screen.say("First person", 30, native::ToastTone::whisper);
    screen.frames();
    const size_t before = allocations;
    screen.frames(second);
    assert(allocations == before);
}

}  // namespace

int main() {
    test_a_notice_hops_in_and_leaves();
    test_a_newer_notice_takes_over();
    test_repeats_are_counted_once();
    test_a_whisper_replaces_the_last_one();
    test_notices_keep_clear_of_what_is_up();
    test_long_text_wraps();
    test_reduced_motion_only_fades();
    test_no_memory_is_taken_while_they_stand();
    std::puts("toasts view tests passed");
}
