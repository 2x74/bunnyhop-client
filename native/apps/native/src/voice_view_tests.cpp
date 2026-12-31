// The list of who is talking: who is on it, where, and that it comes and goes.
#include "voice_hud.hpp"
#include "kit_probe.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <cstdio>
#include <memory>
#include <vector>

namespace {
constexpr float frame_seconds = 1.f / 60;
constexpr int second = 60;

struct Screen {
    native::KitProbe probe;
    native::voice_hud::VoiceView view;
    std::unique_ptr<native::HudScoreboard> players = std::make_unique<native::HudScoreboard>();
    std::vector<native::voice::HudRow> talkers;
    std::vector<native::HudRect> avoid;
    std::string_view line;
    double now = 100;

    Screen() { probe.step_seconds = frame_seconds; }

    void frames(int count) {
        for (int i = 0; i < count; ++i) {
            now += frame_seconds;
            probe.clear();
            view.draw(probe, {1600, 900, 100, now}, talkers, line, *players, avoid);
        }
    }

    const native::KitProbe::Label &label(std::string_view text) const {
        const auto *found = probe.find(text);
        assert(found);
        return *found;
    }
};

void test_talkers_come_and_go() {
    Screen screen;
    screen.frames(1);
    assert(screen.probe.texts == 0);
    screen.talkers = {{.slot = 3, .name = "goobert", .level = .8f}};
    screen.frames(second);
    const float alone = screen.label("goobert").y;
    // At the bottom left; a second talker moves the first one up, on its way and not at once.
    assert(alone > 800 && alone < 900 && screen.label("goobert").x < 100);
    screen.talkers.insert(screen.talkers.begin(), {.slot = 1, .self = true, .name = "you", .level = .5f});
    screen.talkers.push_back({.slot = 5, .name = "keyuu"});
    screen.frames(2);
    assert(screen.label("goobert").y < alone && screen.label("goobert").y > alone - 28);
    screen.frames(second);
    assert(screen.label("you").y < screen.label("goobert").y && screen.label("goobert").y < screen.label("keyuu").y);
    screen.talkers.clear();
    screen.frames(3);
    assert(screen.probe.has("goobert"));
    screen.frames(second);
    assert(screen.probe.texts == 0 && screen.probe.shapes == 0);
}

void test_it_stands_clear_of_the_chat() {
    Screen screen;
    screen.talkers = {{.slot = 3, .name = "goobert"}};
    screen.avoid = {{20, 700, 500, 170}};
    screen.frames(second);
    assert(screen.label("goobert").y < 700);
}

void test_the_line_says_why() {
    Screen screen;
    screen.line = "You need an account to talk.";
    screen.frames(second);
    assert(screen.label("You need an account").opacity == 1);
    screen.line = "";
    screen.frames(2);
    assert(screen.probe.has("You need an account"));
    screen.frames(second);
    assert(screen.probe.texts == 0);
}

void test_the_players_own_place_and_size() {
    Screen screen;
    screen.probe.voice_place = std::array<float, 3>{800, 100, 1.5f};
    screen.talkers = {{.slot = 3, .name = "goobert"}};
    screen.frames(second);
    const auto &name = screen.label("goobert");
    assert(name.x > 800 && name.x < 880 && name.y > 100 && name.y < 145 && name.size > 19);
}

}  // namespace

int main() {
    test_talkers_come_and_go();
    test_it_stands_clear_of_the_chat();
    test_the_line_says_why();
    test_the_players_own_place_and_size();
    std::puts("voice view tests passed");
}
