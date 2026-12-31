#pragma once
// What a map has to collect before its door opens (layout id "items"): "4/11" beside a small drawing of the thing, as
// the website's hud/items.ts. An item picked up lands: the drawing drops in and the number bounces once. The last one
// lands harder, turns the count to the gain colour and sends out a ring.
#include "bunnyhop_native.h"
#include "hud_glyph_sheet.hpp"
#include "hud_text.hpp"
#include "semantic_palette.hpp"
#include "ui_motion.hpp"
#include <algorithm>
#include <array>
#include <cstdint>
#include <string_view>

namespace native {

inline BhItems items_of(BhContext *core) {
    BhItems items{};
    bh_items(core, &items);
    return items;
}

struct ItemCount {
    // BhItems.kind: 1 is the first of item_glyph_ids.
    unsigned kind = 0;
    unsigned have = 0;
    // 0 while there is nothing to show.
    unsigned of = 0;

    bool operator==(const ItemCount &) const = default;
};

inline constexpr std::array<std::string_view, 5> item_glyph_ids = {
        "item-light", "item-coin", "item-key", "item-bottle", "item-ingredient"
};

constexpr unsigned item_glyph(unsigned kind) {
    return kind >= 1 && kind <= item_glyph_ids.size() ? sheet_glyph(item_glyph_ids[kind - 1]) : 0;
}

class ItemsReadout {
public:
    // The game's own count after a frame's ticks, live or in a replay. A pick from longer ago (a jump along a replay)
    // counts without landing.
    void follow(const BhItems &items, uint32_t tick, double tick_interval) {
        constexpr double landing_starts_within_seconds = .3;
        const bool fresh = (double(tick) - items.picked_tick) * tick_interval <= landing_starts_within_seconds;
        const bool picked = items.picks > picks_ && fresh;
        picks_ = items.picks;
        show({items.kind, items.have, items.of}, picked);
    }

    // `landed`: an item was just picked up. The last count stays up while it fades out.
    void show(const ItemCount &count, bool landed) {
        const bool on = item_glyph(count.kind) && count.of > 0;
        fade_.set(on);
        if (!on) return;
        if (count != count_) {
            count_ = count;
            have_.format("%u", count.have);
            of_.format("/%u", count.of);
            if (!landed) landing_seconds_ = landed_long_ago;
        }
        if (landed) landing_seconds_ = 0;
    }

    void step(float seconds) {
        constexpr float fade_seconds = .2f;
        fade_.step(seconds, fade_seconds, fade_seconds);
        landing_seconds_ = std::min(landing_seconds_ + seconds, landed_long_ago);
    }

    // The count as it stands, with nothing on the move: a picture or a video frame.
    void settle() {
        fade_.jump(fade_.shown());
        landing_seconds_ = landed_long_ago;
    }

    bool visible() const { return fade_.progress() > 0; }

    float opacity() const { return fade_.progress(); }

    // Since the last item landed; landed_long_ago when nothing moves.
    float landing_seconds() const { return landing_seconds_; }

    bool full() const { return count_.have >= count_.of; }

    const ItemCount &count() const { return count_; }

    std::string_view have() const { return have_.view(); }

    std::string_view of() const { return of_.view(); }

    // Longer than any spring here takes to come to rest.
    static constexpr float landed_long_ago = 2;

private:
    ItemCount count_;
    HudLabel<16> have_, of_;
    UiFade fade_;
    float landing_seconds_ = landed_long_ago;
    uint32_t picks_ = 0;
};

// Where the parts of a landing item are, `seconds` after it was picked up.
struct ItemLanding {
    // Above its place, in font sizes.
    float mark_above = 0;
    float mark_scale = 1;
    float number_scale = 1;
    float opacity = 1;
    float ring_scale = 0;
    float ring_opacity = 0;

    static ItemLanding at(float seconds, bool last, bool reduced_motion) {
        ItemLanding pose;
        if (seconds >= ItemsReadout::landed_long_ago) return pose;
        if (reduced_motion) {
            constexpr float faint = .35f, clears_seconds = .22f;
            pose.opacity = faint + (1 - faint) * ui_curves::slow_end.at(seconds / clears_seconds);
            return pose;
        }
        constexpr float number_after_seconds = .06f;
        const auto &spring = last ? ui_springs::bouncy : ui_springs::pop;
        const float mark_left = 1 - spring_progress(spring, seconds);
        const float number_left = 1 - spring_progress(spring, seconds - number_after_seconds);
        pose.mark_above = (last ? 1.1f : .7f) * mark_left;
        pose.mark_scale = 1 + (last ? .25f : 0) * mark_left;
        pose.number_scale = 1 + (last ? .6f : .35f) * number_left;
        if (last) pose.add_ring(seconds);
        return pose;
    }

private:
    void add_ring(float seconds) {
        constexpr float after_seconds = .09f, lasts_seconds = .46f;
        constexpr float from_scale = .5f, to_scale = 2.3f, from_opacity = .9f;
        const float time = (seconds - after_seconds) / lasts_seconds;
        if (time <= 0 || time >= 1) return;
        const float along = ui_curves::ease_out.at(time);
        ring_scale = from_scale + (to_scale - from_scale) * along;
        ring_opacity = from_opacity * (1 - along);
    }
};

// Sizes in the element's own units.
struct ItemsLook {
    static constexpr float font_size = 17, mark_side = font_size, gap = 6;
    // From the top of the element's box to the middle of the line.
    static constexpr float middle = 12;
};

template <class Hud>
float items_width(Hud &hud, const ItemsReadout &items) {
    using Look = ItemsLook;
    const float text = hud.overlay_text_width(items.have(), Look::font_size)
                       + hud.overlay_text_width(items.of(), Look::font_size);
    return Look::mark_side + Look::gap + text;
}

// The drawing of the thing, with the text's shadow, and the last one's ring. `x` and `y` are its middle.
template <class Hud>
void draw_item_mark(
        Hud &hud, float x, float y, const ItemsReadout &items, const ItemLanding &landing, const SemanticColor &ink
) {
    constexpr float side = ItemsLook::mark_side, mark_opacity = .85f, shadow_opacity = .6f, shadow_below = 1;
    constexpr float ring_thickness = ItemsLook::font_size * .12f;
    const unsigned cell = item_glyph(items.count().kind);
    const float above = landing.mark_above * ItemsLook::font_size;
    hud.overlay_push_element({.pivot_x = x, .pivot_y = y, .scale = landing.mark_scale, .y = -above});
    hud.overlay_glyph(x - side / 2, y - side / 2 + shadow_below, cell, side, {0, 0, 0, shadow_opacity});
    hud.overlay_glyph(x - side / 2, y - side / 2, cell, side, {ink[0], ink[1], ink[2], ink[3] * mark_opacity});
    hud.overlay_pop();
    if (landing.ring_opacity <= 0) return;
    const SemanticColor ring{ink[0], ink[1], ink[2], ink[3] * landing.ring_opacity};
    hud.overlay_element_ring(x, y, side / 2 * landing.ring_scale, ring_thickness, ring);
}

// Centred on `x`, with `y` the top of its box (hud_geometry.hpp hud_element_size).
template <class Hud>
void draw_items(
        Hud &hud, float x, float y, const ItemsReadout &items, const SemanticColor &plain, const SemanticPalette &palette
) {
    using Look = ItemsLook;
    constexpr float text_middle_per_size = .65f, of_opacity = .65f;
    const auto landing = ItemLanding::at(items.landing_seconds(), items.full(), hud.motion().reduced);
    const SemanticColor &ink = items.full() ? palette.gain : plain;
    const float left = x - items_width(hud, items) / 2, middle = y + Look::middle;
    hud.overlay_push_element({.opacity = items.opacity() * landing.opacity});
    draw_item_mark(hud, left + Look::mark_side / 2, middle, items, landing, ink);

    const float number_left = left + Look::mark_side + Look::gap;
    const float number_width = hud.overlay_text_width(items.have(), Look::font_size);
    const float top = middle - Look::font_size * text_middle_per_size;
    hud.overlay_push_element(
            {.pivot_x = number_left + number_width / 2, .pivot_y = middle, .scale = landing.number_scale}
    );
    hud.overlay_text(number_left, top, items.have(), Look::font_size, ink);
    hud.overlay_pop();
    const SemanticColor fainter{ink[0], ink[1], ink[2], ink[3] * of_opacity};
    hud.overlay_text(number_left + number_width, top, items.of(), Look::font_size, fainter);
    hud.overlay_pop();
}

}  // namespace native
