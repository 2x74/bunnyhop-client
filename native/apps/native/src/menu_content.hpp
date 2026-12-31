#pragma once
#include "hud_geometry.hpp"
#include "hud_text.hpp"
#include "ui_types.hpp"
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string_view>

// What a numbered menu says (web net/hud.ts MenuSpec) and where its rows are, in HUD units: the panel draws from it
// (menu_view.hpp) and a click is matched against it. The rows of a menu a chat line opened take clicks as their digits
// do.
namespace native {

struct MenuRow {
    unsigned digit = 0;
    float top = 0;
    float height = 0;
};

struct MenuRows {
    float left = 0;
    float top = 0;
    float width = 0;
    float height = 0;
    std::array<MenuRow, 12> rows{};
    size_t count = 0;

    void add(unsigned digit, float row_top, float row_height) {
        if (count < rows.size()) rows[count++] = {digit, row_top, row_height};
    }

    bool contains(float x, float y) const { return x >= left && x < left + width && y >= top && y < top + height; }

    // The digit of the row at (x, y), or nothing outside the rows.
    std::optional<unsigned> digit_at(float x, float y) const {
        if (x < left || x >= left + width) return std::nullopt;
        for (size_t i = 0; i < count; ++i)
            if (y >= rows[i].top && y < rows[i].top + rows[i].height) return rows[i].digit;
        return std::nullopt;
    }
};

struct MenuItem {
    enum class Ink : uint8_t { plain, quiet, off, marked };

    unsigned digit = 0;
    HudLabel<128> label;
    // At the row's end: "on", a time, a tier.
    HudLabel<128> detail;
    Ink ink = Ink::plain;
    // Your pick stays lit.
    bool chosen = false;
    // In a vote: how many are for it, and their part of everyone's.
    std::optional<unsigned> votes;
    float share = 0;
    // Drawn as a switch at the row's end.
    std::optional<bool> on;
};

struct MenuContent {
    enum class Kind : uint8_t {
        none,
        guns,
        triggers,
        copy_start,
        race,
        challenge,
        spectate,
        look,
        vote,
        checkpoints,
    };

    Kind kind = Kind::none;
    // The page or step in it. A change of it changes the rows over.
    unsigned step = 0;
    bool wide = false;
    HudLabel<192> title;
    std::array<MenuItem, 10> items;
    size_t count = 0;
    // A slider under the title, and what it says.
    std::optional<float> bar;
    HudLabel<16> bar_label;
    HudLabel<96> hint;
    // The hint goes while the menu is up: its rows stay where they are.
    bool hint_leaves = false;
    std::array<HudLabel<128>, 2> footer;
    size_t footer_lines = 0;
    // What 0 does; empty where 0 does nothing.
    HudLabel<24> exit;

    void begin(Kind opened, unsigned at_step, std::string_view heading, std::string_view exit_label = "Close") {
        kind = opened;
        step = at_step;
        wide = false;
        title.assign(heading);
        count = 0;
        bar.reset();
        hint.assign("");
        hint_leaves = false;
        footer_lines = 0;
        exit.assign(exit_label);
    }

    MenuItem &add(unsigned digit, std::string_view label, std::string_view detail = {}) {
        auto &item = items[std::min(count, items.size() - 1)];
        count = std::min(count + 1, items.size());
        item.digit = digit;
        item.label.assign(label);
        item.detail.assign(detail);
        item.ink = MenuItem::Ink::plain;
        item.chosen = false;
        item.votes.reset();
        item.share = 0;
        item.on.reset();
        return item;
    }

    HudLabel<128> &add_footer(std::string_view line) {
        auto &out = footer[std::min(footer_lines, footer.size() - 1)];
        footer_lines = std::min(footer_lines + 1, footer.size());
        out.assign(line);
        return out;
    }
};

namespace menu_look {
constexpr float from_left = 18.6f;
constexpr float middle_share = .4f;
constexpr float width = 290;
constexpr float wide_width = 350;
constexpr float padding = 13;
constexpr float padding_top = 11;
constexpr float padding_bottom = 8;
constexpr float title_height = 27;
constexpr float bar_height = 27;
constexpr float row_height = 25;
constexpr float line_height = 17;
constexpr float gap = 6;
}  // namespace menu_look

struct MenuLayout {
    MenuRows rows;
    float title_middle = 0;
    // The slider's track: a line of no height, clicked a little above and below it.
    UiRect bar;
    float hint_middle = 0;
    float footer_middle = 0;

    UiRect panel() const { return {rows.left, rows.top, rows.width, rows.height}; }
};

inline MenuLayout menu_layout(const HudGeometry &geometry, const MenuContent &content) {
    using namespace menu_look;
    constexpr float bar_value_width = 50;
    MenuLayout out;
    out.rows.left = from_left;
    out.rows.width = content.wide ? wide_width : width;
    float y = padding_top;
    out.title_middle = y + title_height / 2 - 2;
    y += title_height;
    if (content.bar) {
        out.bar = {from_left + padding + 3, y + bar_height / 2 - 3, out.rows.width - 2 * padding - bar_value_width, 0};
        y += bar_height;
    }
    for (size_t i = 0; i < content.count; ++i, y += row_height)
        out.rows.add(content.items[i].digit, y, row_height);
    if (!content.hint.empty() || content.footer_lines) y += gap;
    if (!content.hint.empty()) {
        out.hint_middle = y + line_height / 2;
        y += line_height;
    }
    out.footer_middle = y + line_height / 2;
    y += float(content.footer_lines) * line_height;
    if (!content.exit.empty()) {
        y += gap - 1;
        out.rows.add(0, y, row_height);
        y += row_height;
    } else
        y += gap - 2;
    out.rows.height = y + padding_bottom;
    const float tallest = out.rows.height + (content.hint_leaves && content.hint.empty() ? line_height : 0);
    out.rows.top = std::round(std::max(from_left, geometry.height * middle_share - tallest / 2));
    for (size_t i = 0; i < out.rows.count; ++i)
        out.rows.rows[i].top += out.rows.top;
    for (float *middle : {&out.title_middle, &out.bar.y, &out.hint_middle, &out.footer_middle})
        *middle += out.rows.top;
    return out;
}

// Where a menu's rows are on this screen.
template <class Menu>
MenuLayout menu_layout_of(const Menu &menu, int width, int height, float percent) {
    MenuContent content;
    menu.fill(content);
    return menu_layout(HudGeometry(width, height, percent), content);
}

}  // namespace native
