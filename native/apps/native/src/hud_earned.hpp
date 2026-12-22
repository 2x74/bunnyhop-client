#pragma once
#include "hud_geometry.hpp"
#include "hud_text.hpp"
#include "name_tags.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <optional>

// What a verified run earned, one row after another on the finish card (website hud/earned-plan.ts and hud/earned.ts).
// The menu works the rows out from the website's catalog and the player's profile (ui/run-earned.ts); this keeps the
// website's order and timing, plays the sounds, draws the rows and hands back what never had its turn.
namespace native {
enum class EarnedKind : unsigned { overall, title, level, achievement, item };

struct EarnedCue {
    HudLabel<32> id;
    double delay = 0;
    float gain = 1;
    float rate = 1;
};

struct EarnedBeat {
    unsigned id = 0;
    EarnedKind kind = EarnedKind::overall;
    // How long it has the stage before the next one lands.
    double seconds = 1;
    HudLabel<96> name;
    // What it was for, already cut to lines that fit (ui/run-earned.ts).
    std::array<HudLabel<112>, 3> lines;
    size_t line_count = 0;
    // Across from the name: the key that puts an item on, or how that went.
    HudLabel<32> side;
    HudLabel<24> key;
    HudLabel<24> code;
    NameColor color = {1, .71f, .24f, 1};
    // The overall place or the level counts from one to the other. No `from`: it's just there.
    std::optional<unsigned> from;
    unsigned to = 0;
    // The way to the next rank title: how full the bar was, how full it is, and what stands at its ends.
    bool way = false;
    float way_was = 0, way_now = 0;
    HudLabel<48> way_from, way_to;
    // A new title: the old one, which the ball hops over.
    HudLabel<48> old_name;
    NameColor old_color = {1, 1, 1, 1};
    std::array<NameColor, 4> badges{};
    size_t badge_count = 0;
    std::array<EarnedCue, 5> cues;
    size_t cue_count = 0;
    // Seconds on the HUD clock when it landed; `still`: it was just there, without movement.
    double landed = -1;
    bool still = false;
    bool worn = false;

    static EarnedBeat parse(const nlohmann::json &value) {
        EarnedBeat beat;
        beat.id = value.value("id", 0u);
        const auto kind = json_text(value, "kind");
        beat.kind = kind == "title"         ? EarnedKind::title
                    : kind == "level"       ? EarnedKind::level
                    : kind == "achievement" ? EarnedKind::achievement
                    : kind == "item"        ? EarnedKind::item
                                            : EarnedKind::overall;
        beat.seconds = std::clamp(value.value("ms", 1000.) / 1000, .1, 5.);
        beat.name.assign(json_text(value, "name", 95));
        if (const auto lines = value.find("lines"); lines != value.end() && lines->is_array())
            for (const auto &line : *lines)
                if (line.is_string() && beat.line_count < beat.lines.size())
                    beat.lines[beat.line_count++].assign(line.get_ref<const std::string &>());
        beat.side.assign(json_text(value, "side", 31));
        beat.key.assign(json_text(value, "key", 23));
        beat.code.assign(json_text(value, "code", 23));
        beat.color = name_color(json_text(value, "color"), beat.color);
        if (const auto from = value.find("from"); from != value.end() && from->is_number_unsigned())
            beat.from = from->get<unsigned>();
        beat.to = value.value("to", 0u);
        if (const auto way = value.find("way"); way != value.end() && way->is_object()) {
            beat.way = true;
            beat.way_was = std::clamp(way->value("was", 0.f), 0.f, 1.f);
            beat.way_now = std::clamp(way->value("now", 0.f), 0.f, 1.f);
            beat.way_from.assign(json_text(*way, "from", 47));
            beat.way_to.assign(json_text(*way, "to", 47));
        }
        beat.old_name.assign(json_text(value, "oldName", 47));
        beat.old_color = name_color(json_text(value, "oldColor"), beat.old_color);
        if (const auto badges = value.find("badges"); badges != value.end() && badges->is_array())
            for (const auto &badge : *badges)
                if (badge.is_string() && beat.badge_count < beat.badges.size())
                    beat.badges[beat.badge_count++] = name_color(badge.get_ref<const std::string &>());
        if (const auto cues = value.find("cues"); cues != value.end() && cues->is_array())
            for (const auto &cue : *cues) {
                if (!cue.is_object() || beat.cue_count == beat.cues.size()) continue;
                auto &stored = beat.cues[beat.cue_count++];
                stored.id.assign(json_text(cue, "id", 31));
                stored.delay = std::clamp(cue.value("ms", 0.) / 1000, 0., 5.);
                stored.gain = std::clamp(cue.value("gain", 1.f), 0.f, 1.f);
                stored.rate = std::clamp(cue.value("rate", 1.f), .25f, 4.f);
            }
        return beat;
    }
};

// Plays the beats one at a time, in order (EarnedSequence): the overall place and the title first, everything after
// them waiting a moment for the standing, which is read after the verdict.
class EarnedRows {
public:
    static constexpr size_t capacity = 8;
    static constexpr double after_seconds = .9;
    static constexpr double after_record_seconds = 1.9;
    static constexpr double standing_wait_seconds = 2.2;

    // What the menu is told: the beats that never had their turn.
    struct Left {
        uint64_t generation = 0;
        std::array<unsigned, capacity> ids{};
        size_t count = 0;
    };

    bool going() const { return going_; }

    size_t size() const { return count_; }

    const EarnedBeat &operator[](size_t i) const { return beats_[i]; }

    void begin(uint64_t generation, const nlohmann::json &beats, double now, bool record) {
        stop();
        generation_ = generation;
        going_ = true;
        free_ = now + (record ? after_record_seconds : after_seconds);
        until_ = now + standing_wait_seconds;
        add(beats);
    }

    // The standing came, or there's nothing to say about it (no beats). `merge`: achievements the verdict had missed.
    // They join the row that `replaces` names while it is still to come, and have a row of their own after it.
    void standing(const nlohmann::json &beats, const nlohmann::json &merge) {
        if (!going_) return;
        until_ = 0;
        if (merge.is_object()) {
            const unsigned replaces = merge.value("replaces", ~0u);
            EarnedBeat *row = nullptr;
            for (size_t i = 0; i < count_; ++i)
                if (beats_[i].id == replaces && beats_[i].landed < 0) row = &beats_[i];
            if (row)
                *row = EarnedBeat::parse(merge.at("joined"));
            else
                push(EarnedBeat::parse(merge.at("own")));
        }
        add(beats);
    }

    // Stops now. What never had its turn waits for take_left().
    void stop() {
        for (size_t i = 0; i < count_; ++i)
            if (beats_[i].landed < 0) leave(beats_[i].id);
        going_ = false;
        count_ = 0;
        cue_count_ = 0;
        until_ = 0;
    }

    // Beats that can't be shown at all (their card is gone, or the HUD is hidden).
    void refuse(uint64_t generation, const nlohmann::json &beats) {
        if (!beats.is_array()) return;
        generation_ = generation;
        for (const auto &beat : beats)
            if (beat.is_object()) leave(beat.value("id", 0u));
    }

    std::optional<Left> take_left() {
        if (!left_.count) return std::nullopt;
        const auto left = left_;
        left_.count = 0;
        return left;
    }

    // Lands what's due and plays the sounds that are due. `silent`: nobody is looking (the menu is over it), so rows
    // are just there. `still`: reduced motion, where the sounds stay.
    template <class Play>
    void tick(double now, bool silent, bool still, Play &&play) {
        if (!going_) return;
        for (;;) {
            EarnedBeat *next = nullptr;
            for (size_t i = 0; i < count_; ++i)
                if (beats_[i].landed < 0 && (!next || beats_[i].kind < next->kind)) next = &beats_[i];
            if (!next) break;
            const double from = std::max(free_, until_ > now && next->kind > EarnedKind::title ? until_ : 0.);
            if (from > now) break;
            free_ = now + next->seconds;
            next->landed = now;
            next->still = silent || still;
            if (silent) continue;
            for (size_t i = 0; i < next->cue_count && cue_count_ < cues_.size(); ++i)
                cues_[cue_count_++] = {next, i, now + (still ? 0 : next->cues[i].delay)};
        }
        for (size_t i = 0; i < cue_count_;) {
            if (cues_[i].at > now) {
                ++i;
                continue;
            }
            const auto &cue = cues_[i].beat->cues[cues_[i].index];
            if (!silent) play(cue.id.view(), cue.gain, cue.rate);
            cues_[i] = cues_[--cue_count_];
        }
    }

    // The item that can be put on now: its row has landed and it hasn't been.
    EarnedBeat *wearable(std::string_view code) {
        for (size_t i = 0; i < count_; ++i) {
            auto &beat = beats_[i];
            if (beat.landed >= 0 && !beat.worn && !beat.code.empty() && beat.code.view() == code) return &beat;
        }
        return nullptr;
    }

    // The row says how putting it on went.
    void worn(unsigned id, std::string_view text) {
        for (size_t i = 0; i < count_; ++i)
            if (beats_[i].id == id) {
                beats_[i].worn = true;
                beats_[i].side.assign(text);
            }
    }

private:
    struct Cue {
        const EarnedBeat *beat = nullptr;
        size_t index = 0;
        double at = 0;
    };

    void push(const EarnedBeat &beat) {
        if (count_ == beats_.size()) {
            leave(beat.id);
            return;
        }
        beats_[count_++] = beat;
    }

    void add(const nlohmann::json &beats) {
        if (!beats.is_array()) return;
        for (const auto &beat : beats)
            if (beat.is_object()) push(EarnedBeat::parse(beat));
    }

    void leave(unsigned id) {
        left_.generation = generation_;
        if (left_.count < left_.ids.size()) left_.ids[left_.count++] = id;
    }

    // Beats keep their place in the array, so the sounds waiting for one can point at it.
    std::array<EarnedBeat, capacity> beats_;
    size_t count_ = 0;
    std::array<Cue, 16> cues_{};
    size_t cue_count_ = 0;
    uint64_t generation_ = 0;
    bool going_ = false;
    double free_ = 0;
    double until_ = 0;
    Left left_;
};

// What the player left behind by restarting, told by one card once they have stood still for a moment (Owed): a
// restart's second in the start zone isn't that. The menu decides what it says (laterCardOf) and is told when it was
// shown.
class LaterCard {
public:
    static constexpr double idle_seconds = 2.5;
    HudLabel<80> title;
    HudLabel<192> text;
    EarnedCue cue;

    void set(const nlohmann::json &message) {
        title.assign(json_text(message, "title", 79));
        text.assign(json_text(message, "text", 191));
        cue.id.assign(json_text(message, "sound", 31));
        cue.gain = std::clamp(message.value("gain", 1.f), 0.f, 1.f);
        cue.rate = std::clamp(message.value("rate", 1.f), .25f, 4.f);
        waiting_ = !title.empty();
        idle_since_.reset();
    }

    // True once, when it's time. `idle`: no run is going and nothing is in front of the game.
    bool take(double now, bool idle) {
        if (!idle || !idle_since_) idle_since_ = idle ? std::optional<double>(now) : std::nullopt;
        if (!waiting_ || !idle_since_ || now - *idle_since_ < idle_seconds) return false;
        waiting_ = false;
        return true;
    }

private:
    bool waiting_ = false;
    std::optional<double> idle_since_;
};

namespace earned_look {
inline constexpr NameColor cream = {.937f, .914f, .867f, 1};
inline constexpr NameColor cream_2 = {.722f, .694f, .643f, 1};
inline constexpr NameColor amber = {1, .706f, .235f, 1};
inline constexpr NameColor gain = {.302f, 1, .533f, 1};
inline constexpr NameColor line = {.937f, .914f, .867f, .09f};
inline constexpr NameColor raised = {.937f, .914f, .867f, .15f};
inline constexpr NameColor ink = {.055f, .055f, .07f, 1};
inline constexpr float pad = 19;
// Every row's words start on one line, as wide as the keys under them.
inline constexpr float mark_width = 66;
inline constexpr float grow_seconds = .2f;
}  // namespace earned_look

inline NameColor faded(NameColor color, float alpha) {
    color[3] *= alpha;
    return color;
}

inline float ease_out(float t) {
    t = std::clamp(t, 0.f, 1.f);
    return 1 - (1 - t) * (1 - t) * (1 - t);
}

// "1,234", as the website writes a place.
template <size_t Capacity>
void format_place(HudLabel<Capacity> &label, unsigned place) {
    if (place >= 1000000)
        label.format("#%u,%03u,%03u", place / 1000000, place / 1000 % 1000, place % 1000);
    else if (place >= 1000)
        label.format("#%u,%03u", place / 1000, place % 1000);
    else
        label.format("#%u", place);
}

template <class Hud>
void draw_disc(Hud &hud, float x, float y, float radius, NameColor color) {
    constexpr unsigned steps = 20;
    for (unsigned i = 0; i < steps; i += 2) {
        const auto at = [&](unsigned step) {
            const float angle = float(step) / steps * 6.2831853f;
            return HudPoint{x + std::cos(angle) * radius, y + std::sin(angle) * radius};
        };
        hud.overlay_quad({HudPoint{x, y}, at(i), at(i + 1), at(i + 2)}, {color, color, color, color});
    }
}

// A key as the menu draws it: a raised box with its name. How wide it is.
template <class Hud>
float draw_key(Hud &hud, float x, float y, std::string_view label, float alpha = 1) {
    const float width = std::max(22.f, hud.overlay_text_width(label, 13) + 16);
    hud.overlay_rect(x, y, width, 22, faded(earned_look::raised, alpha));
    hud.overlay_text(x + width / 2, y + 3, label, 13, faded(earned_look::cream, alpha), true);
    return width;
}

inline float earned_row_height(const EarnedBeat &beat) {
    switch (beat.kind) {
        case EarnedKind::overall:
            return 54;
        case EarnedKind::title:
            return 52;
        case EarnedKind::level:
            return 48;
        default:
            return 33 + 15 * float(std::max<size_t>(1, beat.line_count));
    }
}

// Rows open over a fifth of a second and push the ones under them down.
inline float earned_row_shown(const EarnedBeat &beat, double now) {
    if (beat.landed < 0) return 0;
    return beat.still ? 1 : ease_out(float(now - beat.landed) / earned_look::grow_seconds);
}

inline float earned_height(const EarnedRows &rows, double now) {
    float height = 0;
    for (size_t i = 0; i < rows.size(); ++i)
        height += earned_row_height(rows[i]) * earned_row_shown(rows[i], now);
    return height;
}

// The title stands on top, then the place that came with it (earned.ts ORDER).
inline unsigned earned_order(EarnedKind kind) {
    return kind == EarnedKind::title ? 0 : kind == EarnedKind::overall ? 1 : unsigned(kind);
}

// The website's three hops over the old title (TITLE_LEAD, TITLE_HOPS): each higher than the last.
inline constexpr float title_lead_seconds = .32f;
inline constexpr std::array<float, 3> title_hop_seconds = {.17f, .2f, .25f};
inline constexpr float title_land_seconds = title_lead_seconds + .62f;

template <class Hud>
void draw_title_row(Hud &hud, const EarnedBeat &beat, float x, float y, float age, float alpha) {
    using namespace earned_look;
    constexpr float size = 30;
    const bool hops = !beat.still && !beat.old_name.empty();
    const float since = hops ? age - title_land_seconds : age;
    float width = hud.overlay_text_width(beat.name.view(), size);
    if (hops && since < 0) {
        hud.overlay_text(x, y + 7, beat.old_name.view(), size, faded(beat.old_color, alpha));
        const float old_width = hud.overlay_text_width(beat.old_name.view(), size);
        width = std::max(width, old_width);
        const float into = age - title_lead_seconds;
        if (into >= 0) {
            constexpr std::array<float, 3> up = {12, 18, 26};
            float start = 0;
            for (size_t i = 0; i < title_hop_seconds.size(); ++i) {
                const float t = (into - start) / title_hop_seconds[i];
                if (t < 1 || i + 1 == title_hop_seconds.size()) {
                    const float along = into / (title_land_seconds - title_lead_seconds);
                    const float lift = up[i] * 4 * std::clamp(t, 0.f, 1.f) * (1 - std::clamp(t, 0.f, 1.f));
                    draw_disc(hud, x + old_width * along, y + 33 - lift, 6.6f, faded(ink, alpha));
                    draw_disc(hud, x + old_width * along, y + 33 - lift, 5, {1, 1, 1, alpha});
                    break;
                }
                start += title_hop_seconds[i];
            }
        }
    } else {
        // It jumps up in the old one's place and settles.
        const float t = beat.still ? 1 : std::clamp(since / .4f, 0.f, 1.f);
        const float lift = 9 * 4 * t * (1 - t);
        hud.overlay_text(x, y + 7 - lift, beat.name.view(), size, faded(beat.color, alpha * std::min(1.f, t * 4)));
        const float sub = beat.still ? 1 : std::clamp((since - .26f) / .2f, 0.f, 1.f);
        hud.overlay_text(x + width + 14, y + 20, beat.lines[0].view(), 13, faded(cream_2, alpha * sub));
    }
}

template <class Hud>
void draw_way(Hud &hud, const EarnedBeat &beat, float x, float y, float width, float age, float alpha) {
    using namespace earned_look;
    // The bar fills as the ball hops along it: one hop for a little, up to three for a lot.
    const unsigned hops = unsigned(std::clamp(std::ceil(std::abs(beat.way_now - beat.way_was) * 5), 1.f, 3.f));
    const float total = .26f * hops;
    const float t = beat.still ? 1 : std::clamp((age - .04f) / total, 0.f, 1.f);
    const float filled = beat.way_was + (beat.way_now - beat.way_was) * t;
    hud.overlay_rect(x, y + 14, width, 5, faded(raised, alpha));
    hud.overlay_rect(x, y + 14, width * filled, 5, faded(amber, alpha));
    const float hop = std::fmod(t * hops, 1.f);
    const float lift = t < 1 ? 11 * 4 * hop * (1 - hop) : 0;
    draw_disc(hud, x + width * filled, y + 13.5f - lift, 6.6f, faded(ink, alpha));
    draw_disc(hud, x + width * filled, y + 13.5f - lift, 5, {1, 1, 1, alpha});
    hud.overlay_text(x, y + 23, beat.way_from.view(), 12, faded(cream_2, alpha));
    const float end = hud.overlay_text_width(beat.way_to.view(), 12);
    hud.overlay_text(x + width - end, y + 23, beat.way_to.view(), 12, faded(cream_2, alpha));
}

template <class Hud>
void draw_earned_row(Hud &hud, const EarnedBeat &beat, float left, float y, float width, double now) {
    using namespace earned_look;
    const float age = float(now - beat.landed);
    const float alpha = beat.still ? 1 : std::clamp(age / .14f, 0.f, 1.f);
    const float x = left + pad;
    if (beat.kind != EarnedKind::overall) hud.overlay_rect(left, y, width, 1, faded(line, alpha));
    if (beat.kind == EarnedKind::title) {
        draw_title_row(hud, beat, x, y, age, alpha);
        return;
    }
    HudLabel<32> number;
    if (beat.kind == EarnedKind::overall) {
        // The old place counts down to the new one, fast at first.
        const float t = beat.still || !beat.from ? 1 : ease_out(age / .75f);
        const double from = beat.from.value_or(beat.to);
        format_place(number, unsigned(std::lround(from + (double(beat.to) - from) * t)));
        hud.overlay_text(x, y + 6, number.view(), 23, faded(cream, alpha));
        hud.overlay_text(x, y + 33, beat.lines[0].view(), 13, faded(cream_2, alpha));
        const float words = std::max(150.f, hud.overlay_text_width(beat.lines[0].view(), 13) + 20);
        if (beat.way) draw_way(hud, beat, x + words, y + 7, width - pad * 2 - words, age, alpha);
        return;
    }
    const float words = x + mark_width;
    if (beat.kind == EarnedKind::level) {
        // Up to three quick hops, the last one on the new level.
        const unsigned steps = std::min(3u, std::max(1u, beat.to - std::min(beat.to, beat.from.value_or(beat.to))));
        const int step = beat.still ? int(steps) : int(std::floor((age - .1f) / .15f)) + 1;
        const unsigned shown = step >= int(steps) ? beat.to : beat.from.value_or(beat.to) + unsigned(std::max(0, step));
        number.format("%u", shown);
        const float into = beat.still ? 1 : std::clamp((age - .1f - .15f * float(steps - 1)) / .3f, 0.f, 1.f);
        hud.overlay_text(x, y + 9 - 7 * 4 * into * (1 - into), number.view(), 25, faded(cream, alpha));
    } else if (beat.kind == EarnedKind::achievement) {
        for (size_t i = beat.badge_count; i > 0; --i) {
            // Each badge is stamped on a moment after the one before it.
            const float t = beat.still ? 1 : std::clamp((age - .06f - .13f * float(i - 1)) / .16f, 0.f, 1.f);
            if (t <= 0) continue;
            const float radius = 13 * (1.5f - .5f * ease_out(t));
            const float centre = x + 14 + float(i - 1) * 16;
            draw_disc(hud, centre, y + 24, radius + 1.5f, faded(ink, t));
            draw_disc(hud, centre, y + 24, radius, faded(beat.badges[i - 1], t));
            draw_disc(hud, centre, y + 24, radius * .8f, faded({.07f, .082f, .11f, 1}, t));
            draw_disc(hud, centre, y + 24, radius * .34f, faded(beat.badges[i - 1], t));
        }
    } else {
        const float t = beat.still ? 1 : std::clamp(age / .42f, 0.f, 1.f);
        const float drop = 26 * (1 - ease_out(t));
        hud.overlay_rect(x, y + 9 - drop, 30, 30, faded(raised, t));
        hud.overlay_rect(x + 4, y + 13 - drop, 22, 22, faded(beat.color, t));
    }
    if (!beat.side.empty()) {
        const float side = hud.overlay_text_width(beat.side.view(), 13);
        const float right = left + width - pad;
        hud.overlay_text(right - side, y + 16, beat.side.view(), 13, faded(beat.worn ? gain : cream_2, alpha));
        if (!beat.worn && !beat.key.empty()) {
            const float key = std::max(22.f, hud.overlay_text_width(beat.key.view(), 13) + 16);
            draw_key(hud, right - side - 8 - key, y + 13, beat.key.view(), alpha);
        }
    }
    hud.overlay_text(words, y + 6, beat.name.view(), 15, faded(cream, alpha));
    for (size_t i = 0; i < beat.line_count; ++i)
        hud.overlay_text(words, y + 25 + 15 * float(i), beat.lines[i].view(), 13, faded(cream_2, alpha));
}

template <class Hud>
void draw_earned(Hud &hud, const EarnedRows &rows, float left, float top, float width, double now) {
    float y = top;
    for (unsigned order = 0; order <= unsigned(EarnedKind::item); ++order)
        for (size_t i = 0; i < rows.size(); ++i) {
            const auto &beat = rows[i];
            if (beat.landed < 0 || earned_order(beat.kind) != order) continue;
            draw_earned_row(hud, beat, left, y, width, now);
            y += earned_row_height(beat) * earned_row_shown(beat, now);
        }
}
}  // namespace native
