// The numbered menus as the game draws them: what a player reads, and what moves when.
#include "menu_view.hpp"
#include "kit_probe.hpp"
#include <cassert>
#include <cmath>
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
    native::MenuView view;
    native::MenuContent menu;
    std::optional<std::array<float, 2>> pointer;
    double now = 100;

    Screen() { probe.step_seconds = frame_seconds; }

    void frame(bool open = true) {
        now += frame_seconds;
        probe.clear();
        view.draw(probe, {1920, 1080, 100, now, pointer}, open ? &menu : nullptr);
    }

    void frames(int count, bool open = true) {
        for (int i = 0; i < count; ++i)
            frame(open);
    }

    const native::KitProbe::Label &label(std::string_view text) const {
        const auto *found = probe.find(text);
        assert(found);
        return *found;
    }
};

void fill_ballot(native::MenuContent &menu) {
    menu.begin(native::MenuContent::Kind::vote, 0, "Vote for the next map", "Hide");
    menu.add(1, "bhop_eazy", "T1").votes = 1;
    menu.add(2, "bhop_arcane", "T3").votes = 2;
    menu.items[0].share = 1 / 3.f;
    menu.items[1].share = 2 / 3.f;
    menu.add_footer("20 s left, 3 of 8 voted");
}

void test_the_first_frame_shows_it() {
    Screen screen;
    fill_ballot(screen.menu);
    screen.frame();
    const auto &title = screen.label("Vote for the next map");
    assert(title.opacity > .1f);
    const float arriving = title.x;
    screen.frames(second);
    assert(screen.label("Vote for the next map").x > arriving && screen.label("bhop_arcane").opacity == 1);
    // The digits, the tiers and the way out are all there.
    assert(screen.probe.has("1.") && screen.probe.has("T3") && screen.probe.has("0.") && screen.probe.has("Hide"));
}

void test_a_closed_menu_leaves_with_its_rows() {
    Screen screen;
    fill_ballot(screen.menu);
    screen.frames(second);
    screen.frames(2, false);
    assert(screen.label("bhop_eazy").opacity < 1);
    screen.frames(second / 4, false);
    assert(!screen.view.visible() && screen.probe.texts == 0);
}

void test_a_new_page_replaces_the_rows() {
    Screen screen;
    auto &menu = screen.menu;
    menu.begin(native::MenuContent::Kind::guns, 0, "Weapons");
    for (unsigned digit = 1; digit <= 7; ++digit)
        menu.add(digit, "Category");
    screen.frames(second);
    const float exit_before = screen.label("Close").y;
    menu.begin(native::MenuContent::Kind::guns, 9, "Heavy");
    menu.add(1, "M249");
    screen.frame();
    assert(!screen.probe.has("Category") && screen.label("M249").opacity < 1);
    screen.frames(second);
    assert(screen.label("M249").opacity == 1 && screen.label("Close").y < exit_before);
}

// A vote that comes in rolls its number, and the panel stays where it is.
void test_votes_change_in_place() {
    Screen screen;
    fill_ballot(screen.menu);
    screen.frames(second);
    const float row = screen.label("bhop_eazy").y;
    screen.menu.items[0].votes = 2;
    screen.menu.items[0].chosen = true;
    screen.frame();
    assert(screen.label("bhop_eazy").y == row && screen.label("bhop_eazy").opacity == 1);
}

void test_a_long_name_ends_in_dots() {
    Screen screen;
    screen.menu.begin(native::MenuContent::Kind::spectate, 0, "Spectate");
    screen.menu.add(1, "a_player_whose_name_goes_on_and_on_and_on_and_on", "00:12.345");
    screen.frames(second);
    assert(screen.probe.has("a_player") && screen.probe.has("\u2026") && !screen.probe.has("on_and_on_and_on_and_on"));
    assert(screen.probe.has("00:12.345"));
}

void test_reduced_motion_only_fades() {
    Screen screen;
    screen.probe.preference.reduced = true;
    fill_ballot(screen.menu);
    screen.frame();
    const float x = screen.label("bhop_eazy").x;
    screen.frames(second);
    assert(screen.label("bhop_eazy").x == x);
    screen.frames(2, false);
    assert(screen.label("bhop_eazy").x == x && screen.label("bhop_eazy").opacity < 1);
}

// What a click matches and what is drawn come from the same layout.
void test_rows_are_where_they_are_drawn() {
    Screen screen;
    fill_ballot(screen.menu);
    screen.frames(second);
    const auto layout = native::menu_layout(native::HudGeometry(1920, 1080, 100), screen.menu);
    const auto &drawn = screen.label("bhop_arcane");
    assert(layout.rows.digit_at(drawn.x, drawn.y - 3) == 2u);
    assert(layout.rows.digit_at(screen.label("Hide").x, screen.label("Hide").y - 3) == 0u);
    assert(!layout.rows.digit_at(drawn.x, layout.title_middle) && layout.rows.contains(drawn.x, layout.title_middle));
}

void test_no_memory_per_frame() {
    Screen screen;
    fill_ballot(screen.menu);
    screen.frames(second);
    const size_t before = allocations;
    screen.view.press(1);
    screen.pointer = {60, 360};
    screen.frames(second);
    screen.frames(second, false);
    screen.frames(second);
    assert(allocations == before);
}
}  // namespace

int main() {
    test_the_first_frame_shows_it();
    test_a_closed_menu_leaves_with_its_rows();
    test_a_new_page_replaces_the_rows();
    test_votes_change_in_place();
    test_a_long_name_ends_in_dots();
    test_reduced_motion_only_fades();
    test_rows_are_where_they_are_drawn();
    test_no_memory_per_frame();
    std::puts("menu view passed");
}
