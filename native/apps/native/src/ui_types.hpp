#pragma once
#include <array>
#include <cstdint>

// What a panel tells the interface kit: boxes, colours, poses and labels. No OpenGL here, so a panel and its test
// build without it.
namespace native {

using UiColor = std::array<float, 4>;

struct UiRect {
    float x = 0;
    float y = 0;
    float width = 0;
    float height = 0;

    float right() const { return x + width; }

    float bottom() const { return y + height; }

    UiRect inset(float by) const { return {x + by, y + by, width - 2 * by, height - 2 * by}; }
};

// A box's soft shadow, as CSS draws one: the box pulled in by `inset`, moved down by `drop` and blurred, outside the
// box only. `blur` is its standard deviation, half of CSS's blur radius.
struct UiShadow {
    float inset = 0;
    float drop = 0;
    float blur = 1;
    UiColor color{};
};

struct UiShape {
    UiRect box;
    UiColor fill{};
    float radius = 0;
    // A line just inside the edge.
    float border = 0;
    UiColor border_color{};
};

// Where drawing is allowed, and how far it fades in from the top and bottom edges (a list that scrolls on).
struct UiClip {
    UiRect box{-1e5f, -1e5f, 2e5f, 2e5f};
    float fade_top = 0;
    float fade_bottom = 0;
};

// How a panel, or a part of one, stands while it moves: scaled about a point, shifted and faded.
struct UiPose {
    float pivot_x = 0;
    float pivot_y = 0;
    float scale = 1;
    // On top of the scale: a thing that lands goes wide and low for a moment.
    float wide = 1;
    float tall = 1;
    float x = 0;
    float y = 0;
    float opacity = 1;
};

enum class UiWeight : uint8_t { body, strong, display };  // 500, 650 and 800

struct UiTextStyle {
    int pixels = 16;
    UiWeight weight = UiWeight::strong;
    // Digits as wide as each other, on whole pixels: a running clock doesn't wobble.
    bool tabular = true;
};

enum class UiAlign : uint8_t { left, center, right };

// Text on a panel, its size in the panel's own units.
struct UiLabel {
    float size = 14;
    UiWeight weight = UiWeight::strong;
    bool tabular = false;
    UiAlign align = UiAlign::left;
    // How dark its soft shadow is; text on a panel needs none.
    float shadow = 0;
};

}  // namespace native
