// The items count (hud_items.hpp): when an item lands, what is drawn, and its place in layouts from before it existed.
#undef NDEBUG
#include "hud_items.hpp"
#include "hud_editor_layout.hpp"
#include "kit_probe.hpp"
#include "movement_hud.hpp"
#include <cassert>
#include <iostream>

namespace {
using namespace native;

constexpr double tick_seconds = .01;
constexpr unsigned coin = 2;

BhItems held(unsigned have, unsigned of, unsigned picks, unsigned picked_tick) {
    return {coin, have, of, picks, picked_tick};
}

struct ItemsProbe : KitProbe {
    struct Glyph {
        unsigned cell = 0;
        UiColor color{};
    };

    std::vector<Glyph> glyphs;
    std::vector<std::string> lines;
    UiColor ink{};

    float overlay_text_width(std::string_view text, float size) const { return float(text.size()) * size / 2; }

    void overlay_text(float x, float, std::string_view text, float, const UiColor &color, bool = false) {
        assert(std::isfinite(x));
        if (lines.empty()) ink = color;
        lines.emplace_back(text);
    }

    void overlay_glyph(float, float, unsigned cell, float side, const UiColor &color) {
        assert(side > 0);
        glyphs.push_back({cell, color});
    }

    void overlay_push_element(const UiPose &pose) { overlay_push(pose); }

    void overlay_element_ring(float x, float y, float radius, float thickness, const UiColor &color) {
        overlay_ring(x, y, radius, thickness, color);
    }
};

ItemsProbe drawn(const ItemsReadout &items, bool reduced_motion = false) {
    ItemsProbe hud;
    hud.preference.reduced = reduced_motion;
    draw_items(hud, 400, 700, items, UiColor{1, 1, 1, 1}, semantic_palette("off"));
    hud.overlay_end(0, 0);
    return hud;
}

void test_a_pick_lands_once() {
    ItemsReadout items;
    items.follow({}, 10, tick_seconds);
    items.step(1);
    assert(!items.visible());
    items.follow(held(0, 3, 0, 0), 100, tick_seconds);
    items.step(1);
    assert(items.visible() && items.opacity() == 1 && items.landing_seconds() >= ItemsReadout::landed_long_ago);
    items.follow(held(1, 3, 1, 110), 111, tick_seconds);
    assert(items.landing_seconds() == 0 && items.have() == "1" && items.of() == "/3");
    items.step(.1f);
    items.follow(held(1, 3, 1, 110), 121, tick_seconds);
    assert(items.landing_seconds() > .05f);
    // A checkpoint takes one away and nothing lands, even in the middle of a landing.
    items.follow(held(0, 3, 1, 110), 122, tick_seconds);
    assert(items.landing_seconds() >= ItemsReadout::landed_long_ago && items.have() == "0");
    // Picked up long before the tick a replay jumped to.
    items.follow(held(2, 3, 3, 400), 900, tick_seconds);
    assert(items.landing_seconds() >= ItemsReadout::landed_long_ago && items.have() == "2");
    // Behind the door the last count fades out; it isn't cut off or set to nothing.
    items.follow(held(0, 0, 3, 400), 901, tick_seconds);
    items.step(.1f);
    assert(items.visible() && items.opacity() < 1 && items.have() == "2");
    items.step(1);
    assert(!items.visible());
}

void test_drawing() {
    ItemsReadout items;
    items.show({coin, 2, 3}, false);
    items.settle();
    auto hud = drawn(items);
    assert((hud.lines == std::vector<std::string>{"2", "/3"}));
    assert(hud.glyphs.size() == 2 && hud.glyphs[1].cell == sheet_glyph("item-coin") && hud.rings == 0);
    assert(hud.ink == (UiColor{1, 1, 1, 1}));
    // The last one turns the count to the gain colour and sends out a ring; with less motion it only fades.
    items.show({coin, 3, 3}, true);
    items.step(.2f);
    hud = drawn(items);
    assert(hud.rings == 1 && hud.ink == semantic_palette("off").gain);
    assert(drawn(items, true).rings == 0);
    // An item this version has no drawing of shows nothing.
    ItemsReadout unknown;
    unknown.show({9, 1, 3}, true);
    unknown.step(1);
    assert(!unknown.visible());
}

void test_landing_comes_to_rest() {
    for (const bool last : {false, true}) {
        const auto start = ItemLanding::at(0, last, false);
        assert(start.mark_above > .6f && start.number_scale > 1.3f);
        const auto end = ItemLanding::at(1.5f, last, false);
        assert(std::abs(end.mark_above) < .01f && std::abs(end.number_scale - 1) < .01f && end.ring_opacity == 0);
        assert(ItemLanding::at(0, last, true).opacity < .4f && ItemLanding::at(.3f, last, true).opacity == 1);
        assert(ItemLanding::at(0, last, true).mark_above == 0);
    }
}

// A preset saved before the count existed still reads as that preset, with the count at the preset's place for it.
void test_presets_from_before() {
    for (const auto id : hud_preset_ids) {
        auto settings = patch_settings(default_settings(), hud_preset(id), false);
        const auto place = settings["hudLayoutWeb"]["items"];
        settings["hudLayoutWeb"].erase("items");
        fill_new_hud_elements(settings);
        assert(settings["hudLayoutWeb"]["items"] == place && hud_layout_is_preset(settings, id));
        assert(HudPreferences::from(settings).items_beside_timer);
    }
}

void test_place_beside_a_moved_timer() {
    auto settings = default_settings();
    auto &layout = settings["hudLayoutWeb"];
    const auto place_for = [&](const Json &timer) {
        layout["timer"] = timer;
        layout.erase("items");
        fill_new_hud_elements(settings);
        return layout["items"];
    };
    // The website's own numbers for these timers (hud/layout.ts itemsPlace).
    const Json top{{"on", true}, {"a", 1}, {"x", .1234}, {"y", .05}, {"s", 1.4}};
    assert(place_for(top) == Json({{"on", true}, {"a", 1}, {"x", .0114}, {"y", .05}, {"s", 1.26}}));
    const Json corner{{"on", true}, {"a", 6}, {"x", .02}, {"y", -.1}, {"s", 1.0}};
    assert(place_for(corner) == Json({{"on", true}, {"a", 6}, {"x", .02}, {"y", -.135}, {"s", .9}}));
    assert(HudPreferences::from(settings).items_beside_timer);
    layout["items"]["x"] = .3;
    assert(!HudPreferences::from(settings).items_beside_timer);
}
}  // namespace

int main() {
    test_a_pick_lands_once();
    test_drawing();
    test_landing_comes_to_rest();
    test_presets_from_before();
    test_place_beside_a_moved_timer();
    std::cout << "Items count: landing, drawing and places\n";
    return 0;
}
