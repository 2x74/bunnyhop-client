#pragma once
#include "hud_geometry.hpp"
#include "hud_text.hpp"
#include "medal_moment.hpp"
#include "name_tags.hpp"
#include "panel_look.hpp"
#include "ui_moves.hpp"
#include <algorithm>
#include <array>
#include <cstdint>
#include <optional>
#include <span>
#include <string>
#include <string_view>

// What a run earned beside its medal, in a corner: a new rank, a level, achievements, items. One small popup at a time
// (web hud/pops.ts and earned-plan.ts PopQueue). They wait while you run and while something is in front of the game,
// start once the finish card has had its say, and carry on after a restart. The menu keeps what is still to be told
// (ui/run-pops.ts) and sends it as finished words; this decides when and where one shows and says what was read.
namespace native {

struct ResultPop {
    enum class Kind : uint8_t { rank, level, achievement, item };

    unsigned id = 0;
    Kind kind = Kind::rank;
    double seconds = 2;
    HudLabel<96> name;
    HudLabel<144> sub;
    UiColor color = {1, .706f, .235f, 1};
    // A level's number.
    HudLabel<8> number;
    // The key that puts an item on, and while no result is up: a key the game uses itself only counts on the result.
    HudLabel<24> code;
    HudLabel<24> idle_code;
    HudLabel<144> idle_sub;

    static ResultPop parse(const nlohmann::json &value) {
        constexpr double shortest = .5, longest = 10;
        ResultPop pop;
        pop.id = value.value("id", 0u);
        const auto kind = json_text(value, "kind");
        pop.kind = kind == "level"         ? Kind::level
                   : kind == "achievement" ? Kind::achievement
                   : kind == "item"        ? Kind::item
                                           : Kind::rank;
        pop.seconds = std::clamp(value.value("ms", 2000.) / 1000, shortest, longest);
        pop.name.assign(json_text(value, "name", 95));
        pop.sub.assign(json_text(value, "sub", 143));
        pop.color = name_color(json_text(value, "color"), pop.color);
        pop.number.assign(json_text(value, "number", 7));
        pop.code.assign(json_text(value, "code", 23));
        pop.idle_code.assign(json_text(value, "idleCode", 23));
        pop.idle_sub.assign(json_text(value, "idleSub", 143));
        return pop;
    }
};

// Where a popup of this size goes: bottom right, else bottom left, else as low as it goes on the right and then the
// left. Never over `never` (the speed, the keys, the card), and rather not over the rest of the HUD.
struct PopSpot {
    float x = 0;
    float y = 0;
    bool right = true;
};

namespace pop_detail {
inline bool clear_of(const HudRect &box, std::span<const HudRect> taken) {
    constexpr float margin = 8;
    return std::none_of(taken.begin(), taken.end(), [&](const HudRect &other) {
        return other.width > 0 && box.x - margin < other.x + other.width && other.x < box.x + box.width + margin
               && box.y - margin < other.y + other.height && other.y < box.y + box.height + margin;
    });
}
}  // namespace pop_detail

// `never` comes first in `taken`: its first `never_count` boxes.
inline PopSpot pop_spot(
        float width,
        float height,
        float view_width,
        float view_height,
        std::span<const HudRect> taken,
        size_t never_count
) {
    constexpr float edge = 16, above = 9;
    const float low = view_height - edge;
    const auto at = [&](bool right, float bottom) {
        return PopSpot{right ? view_width - edge - width : edge, bottom - height, right};
    };
    for (const auto boxes : {taken, taken.first(never_count)}) {
        const auto fits = [&](const PopSpot &spot) {
            return spot.y >= edge && pop_detail::clear_of({spot.x, spot.y, width, height}, boxes);
        };
        // From the bottom up: over each thing that stands lower than the last place tried.
        for (float bottom = low; bottom > 0;) {
            for (const bool right : {true, false})
                if (const auto spot = at(right, bottom); fits(spot)) return spot;
            float next = 0;
            for (const auto &box : boxes)
                if (box.width > 0 && box.y - above < bottom) next = std::max(next, box.y - above);
            bottom = next;
        }
    }
    return at(true, low);
}

class ResultPops {
public:
    // no: nothing may show. result: the finish card is up and has said its own. still: no run is going and nothing is
    // in front of the game.
    enum class Gate : uint8_t { no, result, still };

    // One that had to go before this wasn't read: it comes again.
    static constexpr double read_seconds = 1.2;
    static constexpr double between_seconds = .24;
    // Off the card you have to stand this long: a restart's second in the start zone isn't that.
    static constexpr double idle_seconds = 2.5;
    static constexpr float leaves_seconds = .2f;

    // For the menu: a popup came up, or had to go before it was read.
    struct Told {
        unsigned id = 0;
        bool shown = false;
    };

    // Everything that waits, in order; it replaces what waited before.
    void receive(const nlohmann::json &message) {
        waiting_count_ = 0;
        const auto pops = message.find("pops");
        if (pops == message.end() || !pops->is_array()) return;
        for (const auto &pop : *pops)
            if (pop.is_object() && waiting_count_ < waiting_.size()) waiting_[waiting_count_++] = ResultPop::parse(pop);
    }

    // How putting an item on went.
    void worn(const nlohmann::json &message) {
        if (up_ && up_->pop.id == message.value("id", 0u) && !json_flag(message, "ok")) {
            up_->pop.sub.assign("Couldn't equip it");
            up_->worn = false;
        }
    }

    // Shows the next one when it's time, with its sound, and takes the one that is up away.
    template <class Play>
    void step(double now, Gate gate, Play &&play) {
        if (gate != Gate::still)
            still_since_.reset();
        else if (!still_since_)
            still_since_ = now;
        if (up_ && gate != Gate::result && up_->pop.code.view() != up_->pop.idle_code.view()) up_->pop.code.assign("");
        if (up_ && up_->left < 0) {
            if (gate != Gate::no && now < up_->from + up_->pop.seconds) return;
            end(now);
            return;
        }
        if (gate == Gate::no || now < free_ || !waiting_count_) return;
        if (gate == Gate::still && now - *still_since_ < idle_seconds) return;
        up_ = Up{.pop = waiting_[0], .from = now};
        std::move(waiting_.begin() + 1, waiting_.begin() + ptrdiff_t(waiting_count_), waiting_.begin());
        --waiting_count_;
        if (gate == Gate::still && !up_->pop.code.empty()) {
            up_->pop.code = up_->pop.idle_code;
            up_->pop.sub = up_->pop.idle_sub;
        }
        tell({up_->pop.id, true});
        play("medal_pop", 1.f, 1.f);
    }

    std::optional<Told> take_told() {
        if (!told_count_) return std::nullopt;
        const auto told = told_[0];
        told_[0] = told_[1];
        --told_count_;
        return told;
    }

    // The item to put on, once, while its popup is up.
    std::optional<unsigned> press(std::string_view code) {
        if (!up_ || up_->left >= 0 || up_->worn || up_->pop.code.empty() || up_->pop.code.view() != code)
            return std::nullopt;
        up_->worn = true;
        up_->pop.sub.assign("Equipped");
        up_->pop.code.assign("");
        return up_->pop.id;
    }

    bool up() const { return up_.has_value(); }

    // `taken`: what stands on the HUD now, the parts that are never covered first.
    template <class Hud>
    void
    draw(Hud &hud,
         int width,
         int height,
         float percent,
         double now,
         std::span<const HudRect> taken,
         size_t never_count) {
        if (!up_) return;
        if (up_->left >= 0 && now - up_->left >= leaves_seconds) {
            up_.reset();
            return;
        }
        const HudGeometry geometry(width, height, percent);
        hud.overlay_begin(width, height, percent);
        if (!up_->placed) place(hud, geometry, taken, never_count);
        const PanelColors colors = panel_colors(hud);
        hud.overlay_push(pose(now, hud.motion().reduced));
        hud.overlay_frame({.left = up_->spot.x, .top = up_->spot.y, .scale = em});
        draw_pop(hud, colors);
        hud.overlay_unframe();
        hud.overlay_pop();
        hud.overlay_end(width, height);
    }

private:
    // The website's .95rem in HUD units; every length below is in it.
    static constexpr float em = 14.73f;
    static constexpr float height_em = 4.1f, mark_left = .9f, mark = 2.6f, words_left = 4.35f, right_side = 1.1f;
    static constexpr UiLabel name_label{.size = 1.06f, .weight = UiWeight::strong};
    static constexpr UiLabel sub_label{.size = .9f, .weight = UiWeight::body, .tabular = true};

    struct Up {
        ResultPop pop;
        double from = 0;
        // When it began to leave; below 0 while it stays.
        double left = -1;
        bool worn = false;
        bool placed = false;
        PopSpot spot = {};
        float width = 0;
        float words = 0;
    };

    std::array<ResultPop, 4> waiting_{};
    size_t waiting_count_ = 0;
    std::optional<Up> up_;
    double free_ = 0;
    std::optional<double> still_since_;
    std::array<Told, 2> told_{};
    size_t told_count_ = 0;
    FittedLine name_line_;
    FittedLine sub_line_;

    void tell(const Told &told) {
        if (told_count_ < told_.size()) told_[told_count_++] = told;
    }

    void end(double now) {
        if (now - up_->from < std::min(read_seconds, up_->pop.seconds)) tell({up_->pop.id, false});
        up_->left = now;
        free_ = now + between_seconds;
    }

    template <class Hud>
    void place(Hud &hud, const HudGeometry &geometry, std::span<const HudRect> taken, size_t never_count) {
        constexpr float least = 15, most = 24;
        hud.overlay_frame({.scale = em});
        const float words = std::max(
                hud.overlay_label_width(up_->pop.name.view(), name_label),
                hud.overlay_label_width(up_->pop.sub.view(), sub_label)
        );
        hud.overlay_unframe();
        up_->width = std::clamp(words_left + words + right_side, least, most);
        up_->words = up_->width - words_left - right_side;
        up_->spot = pop_spot(up_->width * em, height_em * em, geometry.width, geometry.height, taken, never_count);
        up_->placed = true;
    }

    // In from its side, out downwards.
    UiPose pose(double now, bool calm) const {
        constexpr float comes_from = 1.1f, leaves_to = .7f, calm_seconds = .16f;
        UiPose pose;
        if (up_->left >= 0) {
            const float share = ui_curves::ease_in.at(float(now - up_->left) / leaves_seconds);
            pose.opacity = 1 - share;
            if (!calm) pose.y = leaves_to * height_em * em * share;
            return pose;
        }
        const float seconds = float(now - up_->from);
        if (calm) {
            pose.opacity = std::min(1.f, seconds / calm_seconds);
            return pose;
        }
        const float in = spring_progress(ui_springs::land, seconds);
        pose.x = (up_->spot.right ? 1.f : -1.f) * comes_from * up_->width * em * (1 - in);
        pose.opacity = std::clamp(in, 0.f, 1.f);
        return pose;
    }

    template <class Hud>
    void draw_pop(Hud &hud, const PanelColors &colors) {
        constexpr float radius = .7f, name_middle = 1.42f, sub_middle = 2.72f;
        constexpr UiColor fill{.047f, .047f, .059f, .86f};
        const auto &pop = up_->pop;
        hud.overlay_shape({{0, 0, up_->width, height_em}, fill, radius});
        draw_mark(hud, pop, colors, mark_left + mark / 2, height_em / 2);
        const auto say = [&](FittedLine &line, std::string_view text, float middle, const UiLabel &label, UiColor ink) {
            const auto fitted = line.fit(hud, text, label, up_->words + .01f);
            hud.overlay_label(words_left, middle + hud.overlay_cap(label.size) / 2, fitted, label, ink);
        };
        if (pop.sub.empty()) {
            say(name_line_, pop.name.view(), height_em / 2, name_label, colors.text);
            return;
        }
        say(name_line_, pop.name.view(), name_middle, name_label, colors.text);
        say(sub_line_, pop.sub.view(), sub_middle, sub_label, up_->worn ? colors.gain : colors.dim);
    }

    template <class Hud>
    static void draw_mark(Hud &hud, const ResultPop &pop, const PanelColors &colors, float x, float y) {
        const auto disc = [&](float radius, const UiColor &color) {
            hud.overlay_shape({{x - radius, y - radius, 2 * radius, 2 * radius}, color, radius});
        };
        const auto square = [&](float side, float radius, const UiColor &color) {
            hud.overlay_shape({{x - side / 2, y - side / 2, side, side}, color, radius});
        };
        constexpr UiColor inside{.07f, .082f, .11f, 1};
        if (pop.kind == ResultPop::Kind::level) {
            constexpr UiLabel label{
                    .size = 1.75f, .weight = UiWeight::display, .tabular = true, .align = UiAlign::center
            };
            hud.overlay_label(x, y + hud.overlay_cap(label.size) / 2, pop.number.view(), label, colors.accent);
        } else if (pop.kind == ResultPop::Kind::achievement) {
            disc(1.15f, pop.color);
            disc(.94f, inside);
            disc(.42f, pop.color);
        } else if (pop.kind == ResultPop::Kind::item) {
            square(2.3f, .35f, faded(colors.text, .13f));
            square(1.6f, .25f, pop.color);
        } else
            draw_arches(hud, x, y, pop.color);
    }

    // The bunnyhop.lol mark (web brand/mark.ts): three hops, each higher than the last, and the ball at rest.
    template <class Hud>
    static void draw_arches(Hud &hud, float x, float y, const UiColor &color) {
        constexpr float across = 2.5f, unit = across / 1075, tall = 708 * unit, pen = 118.68f * unit;
        constexpr std::array<float, 4> legs = {59.34f, 296.02f, 552.7f, 831.38f};
        constexpr std::array<float, 3> tops = {300, 490, 708};
        constexpr float ball_x = 1004.7f, ball = 70 * unit;
        const float left = x - across / 2, floor = y + tall / 2;
        for (size_t i = 0; i < tops.size(); ++i) {
            const float from = left + legs[i] * unit, to = left + legs[i + 1] * unit;
            const float reach = (to - from + pen) / 2, shoulder = floor - tops[i] * unit + reach;
            hud.overlay_arc((from + to) / 2, shoulder, reach, pen, .75f, 1.25f, color);
            for (const float leg : {from, to})
                hud.overlay_shape({{leg - pen / 2, shoulder, pen, floor - shoulder}, color});
        }
        hud.overlay_shape({{left + ball_x * unit - ball, floor - 2 * ball, 2 * ball, 2 * ball}, {1, 1, 1, 1}, ball});
    }
};

// The popup in a corner that is free: never over the speed, the keys or the card (`card` in HUD units, no height while
// it's down), and rather not over anything else on the HUD.
template <class Hud>
void draw_corner_pops(Hud &hud, int width, int height, float percent, double now, const HudRect &card) {
    if (!hud.pops.up()) return;
    const float unit = 1 / HudGeometry(width, height, percent).scale;
    std::array<HudRect, hud_ids.size() + 1> taken{};
    size_t count = 0;
    const auto take = [&](std::string_view id) {
        const HudRect pixels = hud.drawn_bounds(id);
        taken[count++] = {pixels.x * unit, pixels.y * unit, pixels.width * unit, pixels.height * unit};
    };
    if (card.height > 0) taken[count++] = card;
    take("speed");
    take("keys");
    const size_t never = count;
    for (const auto id : hud_ids)
        if (id != "speed" && id != "keys") take(id);
    hud.pops.draw(hud, width, height, percent, now, std::span(taken).first(count), never);
}

inline std::string pop_told_script(const ResultPops::Told &told) {
    return "window.bunnyhopNativeMenu?.onPop?.(" + std::to_string(told.id) + "," + (told.shown ? "true" : "false")
           + ")";
}

inline std::string pop_equip_script(unsigned id) {
    return "window.bunnyhopNativeMenu?.onResultEquip?.(" + std::to_string(id) + ")";
}

}  // namespace native
