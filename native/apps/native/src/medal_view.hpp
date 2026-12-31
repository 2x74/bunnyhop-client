#pragma once
#include "medal_moment.hpp"
#include "medal_picture.hpp"
#include "panel_look.hpp"
#include "ui_moves.hpp"
#include "ui_shards.hpp"
#include <algorithm>
#include <array>
#include <cmath>

// Draws the medal part of the finish card (web hud/medal.ts and medal.css): the carrot you have, what the next one
// needs, and the rail with the map's times and your run on it. Lengths are the card's em, from its top left corner.
// Nothing here remembers anything: every picture follows from the moment and the clock.
namespace native {

struct MedalFrame {
    double now = 0;
    float card_width = 0;
    PanelColors colors;
    // Potato graphics: fewer shards, no glow, no light over the time.
    bool plain = false;
};

inline constexpr UiColor record_gold = {1, .831f, .369f, 1};
inline constexpr std::array<UiColor, 3> record_lights = {{
        record_gold,
        {1, .965f, .816f, 1},
        {1, .706f, .235f, 1},
}};

namespace medal_layout {
inline constexpr float slot = 6, slot_x = 1.25f, slot_y = .8f, words_x = 8.4f;
inline constexpr float name_size = 2.5f, name_middle = 3.1f, line_size = 1.12f, line_middle = 5.3f;
inline constexpr float rail_side = 1.75f, bar_middle = 10.66f, bar_height = .32f;
inline constexpr float mark = 2.5f, mark_middle = 8.75f, time_size = .95f, time_middle = 11.89f;
inline constexpr float dot = 1.3f, dot_edge = .26f, dot_glow = 1;
// The line under it all.
inline constexpr float bottom = 13.2f;
}  // namespace medal_layout

namespace medal_detail {
// CSS's transforms on a drawing's box: scaled and turned about a point of it, then moved by a share of its size.
struct Stand {
    float wide = 1;
    float tall = 1;
    float degrees = 0;
    float x = 0;
    float y = 0;
};

template <class Hud>
void draw_picture(
        Hud &hud,
        MedalPicture picture,
        const UiRect &box,
        const Stand &stand,
        float opacity = 1,
        float pivot_across = .5f,
        float pivot_down = .5f
) {
    constexpr float radians_per_degree = .01745329f;
    const float radians = stand.degrees * radians_per_degree;
    const float cosine = std::cos(radians), sine = std::sin(radians);
    const float from_x = (.5f - pivot_across) * box.width * stand.wide;
    const float from_y = (.5f - pivot_down) * box.height * stand.tall;
    const float middle_x = box.x + (pivot_across + stand.x) * box.width + from_x * cosine - from_y * sine;
    const float middle_y = box.y + (pivot_down + stand.y) * box.height + from_x * sine + from_y * cosine;
    const float width = box.width * stand.wide, height = box.height * stand.tall;
    hud.overlay_medal({middle_x - width / 2, middle_y - height / 2, width, height}, picture, radians, opacity);
}

inline float milliseconds(double now, double from) {
    return float((now - from) * 1000);
}

// Down hard, one overshoot, still at 70% of its time (the plan's `hit` is where it reaches the slot).
inline float drop(float share) {
    constexpr std::array keys = {
            UiKey{0, 0},
            UiKey{.09f, .32f},
            UiKey{.19f, .74f},
            UiKey{.29f, 1.05f},
            UiKey{.37f, 1.14f},
            UiKey{.46f, 1.09f},
            UiKey{.6f, 1},
            UiKey{.7f, .985f},
            UiKey{1, 1},
    };
    return along(keys, std::min(share, 1.f));
}

// How the new carrot comes down into its slot, `ms` after it started.
inline Stand landing(size_t medal, float ms, float &opacity) {
    constexpr std::array<float, 4> starts_at = {1.9f, 2.2f, 2.7f, 3.3f};
    constexpr float shows_at = .1f, first_step = .86f;
    const float share = drop(ms / float(medal_times::fall[medal]));
    const float size = starts_at[medal], turn = float(medal);
    const std::array scale = {UiKey{0, size}, UiKey{shows_at, size * first_step}, UiKey{1, 1}};
    const std::array degrees = {UiKey{0, 10 + turn * 4}, UiKey{shows_at, 8 + turn * 3}, UiKey{1, 0}};
    opacity = std::clamp(share / shows_at, 0.f, 1.f);
    return {.wide = along(scale, share), .tall = along(scale, share), .degrees = along(degrees, share)};
}

// The carrot that is already there jumps and comes down again: a record.
inline Stand beat(size_t medal, float ms_to_hit) {
    constexpr float hits_at = .3f;
    constexpr UiCurve down{.6f, 0, .9f, .5f};
    constexpr std::array scale = {
            UiKey{0, 1}, UiKey{.16f, 1.5f, down}, UiKey{hits_at, 1}, UiKey{.42f, .9f}, UiKey{1, 1}
    };
    constexpr std::array degrees = {UiKey{0, 0}, UiKey{.16f, 9, down}, UiKey{hits_at, 0}, UiKey{1, 0}};
    constexpr std::array up = {UiKey{0, 0}, UiKey{.16f, -.135f, down}, UiKey{hits_at, 0}, UiKey{1, 0}};
    const float time = hits_at - ms_to_hit / float(medal_times::fall[medal]);
    if (time <= 0 || time >= 1) return {};
    const float share = ui_curves::slow_end.at(time);
    const float size = along(scale, share);
    return {.wide = size, .tall = size, .degrees = along(degrees, share), .y = along(up, share)};
}

// The old carrot goes over the side; false once it's gone.
inline bool thrown_off(float ms, Stand &stand, float &opacity) {
    constexpr float seconds_ms = 620, turns_at = .35f;
    constexpr UiCurve whole{.1f, .7f, .4f, 1}, down{.5f, 0, .9f, .6f};
    constexpr std::array across = {UiKey{0, 0}, UiKey{turns_at, -.55f, down}, UiKey{1, -1.05f}};
    constexpr std::array fallen = {UiKey{0, 0}, UiKey{turns_at, -.3f, down}, UiKey{1, 1.5f}};
    constexpr std::array degrees = {UiKey{0, 0}, UiKey{turns_at, -70, down}, UiKey{1, -200}};
    constexpr std::array shown = {UiKey{0, 1}, UiKey{turns_at, 1, down}, UiKey{1, 0}};
    if (ms >= seconds_ms) return false;
    const float share = whole.at(ms / seconds_ms);
    stand = {.degrees = along(degrees, share), .x = along(across, share), .y = along(fallen, share)};
    opacity = along(shown, share);
    return true;
}

// The crown falls, goes flat on the carrot at 0 and settles.
inline Stand crown_fall(float ms_after, float &opacity) {
    constexpr float falls_ms = 310, shows_ms = 90, settles_ms = 280;
    constexpr UiCurve falling{.5f, 0, .9f, .6f}, up{.2f, .8f, .4f, 1};
    if (ms_after < 0) {
        const float share = falling.at(1 + ms_after / falls_ms);
        opacity = std::clamp((falls_ms + ms_after) / shows_ms, 0.f, 1.f);
        const float flat = std::clamp((share - .8f) / .2f, 0.f, 1.f);
        return {.wide = 1 + .12f * flat, .tall = 1 - .2f * flat, .degrees = 34 * (1 - share), .y = -.56f * (1 - share)};
    }
    opacity = 1;
    constexpr std::array wide = {UiKey{0, 1.12f, up}, UiKey{.4f, 1, falling}, UiKey{1, 1}};
    constexpr std::array tall = {UiKey{0, .8f, up}, UiKey{.4f, 1, falling}, UiKey{1, 1}};
    constexpr std::array degrees = {UiKey{0, 0, up}, UiKey{.4f, -2, falling}, UiKey{1, 0}};
    constexpr std::array height = {UiKey{0, 0, up}, UiKey{.4f, -.1f, falling}, UiKey{1, 0}};
    const float time = std::min(1.f, ms_after / settles_ms);
    return {.wide = along(wide, time),
            .tall = along(tall, time),
            .degrees = along(degrees, time),
            .y = along(height, time)};
}

template <class Hud>
void draw_crown(Hud &hud, const UiRect &box, const Stand &stand, float opacity = 1) {
    constexpr float seat_across = .41f, seat_down = .3f;
    draw_picture(hud, MedalPicture::crown, box, stand, opacity, seat_across, seat_down);
}

// Rays, then a glow, behind the carrot from the hit on.
template <class Hud>
void draw_light(Hud &hud, const UiRect &slot, const MedalImpact &impact, Medal medal, float ms) {
    constexpr float reach = .7f, starts_at = .5f, peak_at = .12f, ends_at = 1.08f, spin = 1.2217f, rays_peak = .9f;
    constexpr float ray_apart = .41888f, ray_width = .12217f, gold_peak = .9f;
    constexpr UiColor ray{.745f, .941f, 1, .55f}, gold{1, .769f, .251f, .75f}, none{1, .769f, .251f, 0};
    constexpr UiColor blue{.51f, .839f, 1, .95f}, violet{.478f, .302f, 1, .35f};
    constexpr std::array size = {UiKey{0, starts_at}, UiKey{peak_at, 1}, UiKey{1, ends_at}};
    constexpr std::array shown = {UiKey{0, 0}, UiKey{peak_at, 1}, UiKey{1, 0}};
    const auto box = [&](float share) {
        return slot.inset(slot.width * (.5f - (.5f + reach) * along(size, share)));
    };
    if (impact.rays_ms > 0 && ms >= 0 && ms < impact.rays_ms) {
        const float share = ui_curves::slow_end.at(ms / impact.rays_ms);
        hud.overlay_rays(box(share), spin * share, ray_apart, ray_width, faded(ray, rays_peak * along(shown, share)));
    }
    if (impact.glow_ms > 0 && ms >= 0 && ms < impact.glow_ms) {
        const float share = ui_curves::slow_end.at(ms / impact.glow_ms), light = along(shown, share);
        if (medal == Medal::diamond)
            hud.overlay_glow(box(share), faded(blue, light), faded(violet, light), .55f);
        else
            hud.overlay_glow(box(share), faded(gold, gold_peak * light), none, 1);
    }
}

template <class Hud>
void draw_rings(Hud &hud, const UiRect &slot, const MedalImpact &impact, float ms) {
    constexpr float starts_at = .55f, thickness = .26f, starts_shown = .95f;
    for (size_t i = 0; i < impact.ring_count; ++i) {
        const auto &ring = impact.rings[i];
        const float time = (ms - ring.delay) / ring.ms;
        if (time < 0 || time >= 1) continue;
        const float share = ui_curves::ease_out.at(time), size = ui_moves::between(starts_at, ring.to, share);
        hud.overlay_ring(
                slot.x + slot.width / 2,
                slot.y + slot.height / 2,
                slot.width / 2 * size,
                thickness * size,
                faded(ring.color, starts_shown * (1 - share))
        );
    }
}

template <class Hud>
void draw_slot(Hud &hud, const MedalMoment &moment, const MedalFrame &frame) {
    using namespace medal_layout;
    constexpr float outline_goes_ms = 60;
    const UiRect box{slot_x, slot_y, slot, slot};
    const Medal medal = moment.held();
    const auto &impact = medal_impact(medal);
    const bool moves = !moment.still() && moment.hit() != MedalMoment::never;
    const float after_hit = moves ? milliseconds(frame.now, moment.hit()) : -1e9f;
    const bool lands = moves && moment.plan().hit && moment.beats() == MedalMoment::never;
    const float falling = after_hit + float(medal_times::hit[medal_index(medal)]);
    if (lands) {
        const Medal before = moment.result().before;
        Stand stand;
        float opacity = before == Medal::none ? 1 - std::max(0.f, falling) / outline_goes_ms : 1;
        const bool there = falling <= 0 || (before == Medal::none ? opacity > 0 : thrown_off(falling, stand, opacity));
        if (there) draw_picture(hud, medal_picture(before), box, stand, opacity);
        if (there && moment.plan().crowned && before != Medal::none) draw_crown(hud, box, stand, opacity);
    }
    if (moves) draw_rings(hud, box, impact, after_hit);
    Stand stand;
    float opacity = 1;
    if (lands) stand = landing(medal_index(medal), falling, opacity);
    if (moment.beats() != MedalMoment::never) stand = beat(medal_index(medal), -after_hit);
    if (!lands || falling > 0) {
        draw_picture(hud, medal_picture(medal), box, stand, opacity);
        if (moment.crowned()) draw_crown(hud, box, stand, opacity);
    }
    if (moment.crown_lands() == MedalMoment::never) return;
    float crown_opacity = 1;
    const float after_crown = milliseconds(frame.now, moment.crown_lands());
    const Stand crown = moment.still() ? Stand{} : crown_fall(after_crown, crown_opacity);
    if (crown_opacity > 0) draw_crown(hud, box, crown, crown_opacity);
}

template <class Hud>
void draw_line(Hud &hud, const MedalLine &line, std::string_view left, const PanelColors &colors, float opacity) {
    using namespace medal_layout;
    constexpr UiLabel plain{.size = line_size, .weight = UiWeight::strong, .tabular = true};
    const float baseline = line_middle + hud.overlay_cap(line_size) / 2;
    const UiColor quiet = faded(colors.dim, opacity), bold = faded(colors.text, opacity);
    float x = words_x;
    const auto part = [&](std::string_view text, const UiColor &color) {
        if (!text.empty()) x += hud.overlay_label(x, baseline, text, plain, color);
    };
    part(line.before.view(), quiet);
    part(line.at.view(), bold);
    part(line.after.view(), quiet);
    part(left, quiet);
    part(line.end.view(), quiet);
}

template <class Hud>
void draw_name(Hud &hud, std::string_view name, const UiColor &color) {
    using namespace medal_layout;
    constexpr UiLabel label{.size = name_size, .weight = UiWeight::display};
    hud.overlay_label(words_x, name_middle + hud.overlay_cap(name_size) / 2, name, label, color);
}

template <class Hud>
void draw_medal_name(Hud &hud, Medal medal, const PanelColors &colors, float opacity) {
    if (medal == Medal::none)
        draw_name(hud, "No medal yet", faded(colors.dim, opacity));
    else
        draw_name(hud, medal_look(medal).name, faded(medal_look(medal).middle, opacity));
}

// What is left to the next medal, on its way down with the dot.
inline HudLabel<24> left_to_go(const MedalMoment &moment, const MedalFrame &frame) {
    const auto &plan = moment.plan();
    const auto &result = moment.result();
    const Medal next = next_medal(result.now, result.times);
    if (moment.still() || frame.plain || moment.settled() != MedalMoment::never || plan.kind != MedalKind::better
        || !result.best || next == Medal::none)
        return moment.line().left;
    const double to = double(result.ms) - result.times.at(next), from = double(*result.best) - result.times.at(next);
    const double time = std::clamp(double(milliseconds(frame.now, moment.leaves())) / plan.steps[0].ms, 0., 1.);
    HudLabel<24> label;
    format_short_time(label, std::llround(from + (to - from) * (1 - std::pow(1 - time, 4))));
    return label;
}

template <class Hud>
void draw_words(Hud &hud, const MedalMoment &moment, const MedalFrame &frame) {
    using namespace medal_layout;
    constexpr float old_go_ms = 90, new_after_ms = 150, new_ms = 320, new_from = -1, record_size = 1.25f;
    if (frame.now >= moment.crown_lands()) {
        const float seconds = moment.still() ? 1 : float(frame.now - moment.crown_lands());
        const float grown = ui_moves::between(record_size, 1, spring_progress(ui_springs::pop, seconds));
        hud.overlay_push({.pivot_x = words_x, .pivot_y = name_middle, .scale = grown});
        draw_name(hud, "World record", record_gold);
        hud.overlay_pop();
        MedalLine line;
        line.before.assign("Yours until someone beats it");
        draw_line(hud, line, {}, frame.colors, 1);
        return;
    }
    const bool lands = !moment.still() && moment.plan().kind == MedalKind::fresh && moment.beats() == MedalMoment::never
                       && moment.hit() != MedalMoment::never;
    float shown = 1;
    if (lands) {
        const float touches = float(medal_times::hit[medal_index(moment.held())]);
        const float falling = milliseconds(frame.now, moment.hit()) + touches;
        const float old = 1 - std::max(0.f, falling) / old_go_ms;
        if (old > 0) {
            draw_medal_name(hud, moment.result().before, frame.colors, old);
            draw_line(hud, moment.old_line(), moment.old_line().left.view(), frame.colors, old);
        }
        shown = ui_curves::ease_out.at((falling - new_after_ms) / new_ms);
        if (shown <= 0) return;
    }
    const auto left = left_to_go(moment, frame);
    hud.overlay_push({.x = new_from * (1 - shown), .opacity = shown});
    draw_medal_name(hud, moment.held(), frame.colors, 1);
    draw_line(hud, moment.line(), left.view(), frame.colors, 1);
    hud.overlay_pop();
}

// When the dot passes a medal, or nothing for one it doesn't pass.
inline std::optional<float> passed_ms(const MedalMoment &moment, Medal medal, double now) {
    const auto &plan = moment.plan();
    if (moment.still() || moment.settled() != MedalMoment::never) return std::nullopt;
    for (size_t i = 0; i < plan.pass_count; ++i)
        if (plan.passes[i].medal == medal) return milliseconds(now, moment.leaves()) - float(plan.passes[i].at);
    return std::nullopt;
}

template <class Hud>
void draw_mark(Hud &hud, const MedalMoment &moment, const MedalRail::Mark &place, float x, const MedalFrame &frame) {
    using namespace medal_layout;
    constexpr float drops_ms = 460, drops_from = 2.1f, above = -.12f, wakes_ms = 160, asleep = .55f;
    const bool got = place.medal <= moment.held();
    const auto passed = got ? passed_ms(moment, place.medal, frame.now) : std::nullopt;
    const bool earned = got && passed.value_or(0) >= 0;
    Stand stand;
    if (passed && *passed >= 0 && *passed < drops_ms) {
        const float share = drop(*passed / drops_ms);
        const float size = ui_moves::between(drops_from, 1, share);
        stand = {.wide = size, .tall = size, .y = above * (1 - share) * size};
    }
    const UiRect box{x - mark / 2, mark_middle - mark / 2, mark, mark};
    draw_picture(hud, medal_picture(earned ? place.medal : Medal::none), box, stand);
    constexpr UiLabel label{.size = time_size, .weight = UiWeight::strong, .tabular = true, .align = UiAlign::center};
    HudLabel<24> time;
    format_short_time(time, int64_t(place.ms));
    const float awake = passed ? asleep + (1 - asleep) * std::clamp(*passed / wakes_ms, 0.f, 1.f) : 1;
    const UiColor color = got ? faded(frame.colors.text, awake) : frame.colors.faint;
    hud.overlay_label(x, time_middle + hud.overlay_cap(time_size) / 2, time.view(), label, color);
}

template <class Hud>
void draw_dot(Hud &hud, const MedalMoment &moment, float x, double now) {
    using namespace medal_layout;
    constexpr float pops_from = 1.7f, glow_strength = .45f;
    constexpr UiColor white{1, 1, 1, 1}, edge{.078f, .078f, .094f, 1};
    float size = 1;
    const auto &plan = moment.plan();
    // It comes to rest with a small pop when nothing lands.
    const double rests = moment.leaves() + plan.length_ms() / 1000.;
    if (!moment.still() && moment.settled() == MedalMoment::never && plan.kind != MedalKind::fresh && now >= rests)
        size = ui_moves::between(pops_from, 1, spring_progress(ui_springs::pop, float(now - rests)));
    const float radius = dot / 2 * size;
    const auto circle = [&](float reach, const UiColor &color) {
        hud.overlay_shape({{x - reach, bar_middle - reach, 2 * reach, 2 * reach}, color, reach});
    };
    const float lit = radius + dot_glow * size;
    hud.overlay_glow(
            {x - lit, bar_middle - lit, 2 * lit, 2 * lit},
            faded(white, glow_strength),
            faded(white, glow_strength * .4f),
            radius / lit
    );
    circle(radius + dot_edge * size, edge);
    circle(radius, white);
}

template <class Hud>
void draw_rail(Hud &hud, const MedalMoment &moment, const MedalFrame &frame) {
    using namespace medal_layout;
    constexpr float raised = .13f;
    const auto &plan = moment.plan();
    const float left = rail_side, width = frame.card_width - 2 * rail_side;
    const bool settled = moment.settled() != MedalMoment::never;
    const double way = moment.still() ? plan.length_ms() : milliseconds(frame.now, moment.leaves());
    const double dot = plan.dot(std::max(0., way));
    const double filled = settled ? moment.settled_fill() : plan.kind == MedalKind::slower ? plan.steps[0].from : dot;
    const auto bar = [&](double share, const UiColor &color) {
        const float length = std::max(bar_height, width * float(share));
        hud.overlay_shape({{left, bar_middle - bar_height / 2, length, bar_height}, color, bar_height / 2});
    };
    bar(1, faded(frame.colors.text, raised));
    if (filled > 0) bar(filled, frame.colors.text);
    for (size_t i = 0; i < plan.rail.count; ++i) {
        const auto &place = plan.rail.marks[i];
        draw_mark(hud, moment, place, left + width * float(place.x), frame);
    }
    const auto stands = settled ? moment.settled_dot() : std::optional(dot);
    if (stands) draw_dot(hud, moment, left + width * float(*stands), frame.now);
}
}  // namespace medal_detail

template <class Hud>
void draw_medal(Hud &hud, const MedalMoment &moment, const MedalFrame &frame) {
    using namespace medal_layout;
    constexpr float settles_ms = 260, settles_from = .35f, still_ms = 240, side = 1.25f, line_strength = .08f;
    float shown = 1;
    if (moment.settled() != MedalMoment::never) {
        const float share = std::min(1.f, medal_detail::milliseconds(frame.now, moment.settled()) / settles_ms);
        shown = settles_from + (1 - settles_from) * share;
    } else if (moment.still())
        shown = std::clamp(medal_detail::milliseconds(frame.now, moment.fade_from()) / still_ms, 0.f, 1.f);
    hud.overlay_push({.opacity = shown});
    if (!frame.plain && !moment.still() && moment.hit() != MedalMoment::never) {
        const float after_hit = medal_detail::milliseconds(frame.now, moment.hit());
        const UiRect box{slot_x, slot_y, slot, slot};
        medal_detail::draw_light(hud, box, medal_impact(moment.held()), moment.held(), after_hit);
    }
    medal_detail::draw_rail(hud, moment, frame);
    medal_detail::draw_words(hud, moment, frame);
    medal_detail::draw_slot(hud, moment, frame);
    hud.overlay_pop();
    const UiRect under{side, bottom, frame.card_width - 2 * side, hud.overlay_pixel()};
    hud.overlay_shape({under, faded(frame.colors.text, line_strength)});
}

// What flies off the medal as it hits and off the crown as it lands, over everything else.
template <class Hud>
void draw_medal_shards(Hud &hud, const MedalMoment &moment, const MedalFrame &frame) {
    using namespace medal_layout;
    constexpr float plain_share = .35f;
    if (moment.still()) return;
    UiShardBurst burst;
    burst.unit = frame.card_width * 2;
    burst.x = slot_x + slot / 2;
    burst.y = slot_y + slot / 2;
    const auto fly = [&](double at, int count, uint32_t seed) {
        if (at == MedalMoment::never) return;
        burst.count = frame.plain ? int(std::lround(float(count) * plain_share)) : count;
        burst.seed = seed;
        draw_shards(hud, burst, float(frame.now - at));
    };
    if (moment.held() != Medal::none) {
        const auto &impact = medal_impact(moment.held());
        burst.colors = {impact.colors.data(), impact.color_count};
        burst.power = impact.power;
        burst.size = impact.size;
        burst.gravity = impact.gravity;
        fly(moment.hit(), impact.shards, 1);
    }
    constexpr int crown_shards = 26;
    burst.colors = record_lights;
    burst.power = .5f;
    burst.size = .011f;
    burst.gravity = 1;
    fly(moment.crown_lands(), crown_shards, 2);
}

// How far down the hit pushes the card, in em.
inline float medal_dip(const MedalMoment &moment, double now) {
    constexpr float lasts = .7f, lowest_at = .2f;
    if (moment.still() || moment.hit() == MedalMoment::never || moment.held() == Medal::none) return 0;
    const auto &impact = medal_impact(moment.held());
    const float time = medal_detail::milliseconds(now, moment.hit()) / (impact.push_ms * lasts);
    if (time <= 0 || time >= 1) return 0;
    const std::array keys = {UiKey{0, 0}, UiKey{lowest_at, impact.dip}, UiKey{1, 0}};
    return along(keys, ui_curves::slow_end.at(time));
}

// The light that crosses the big time: from the hit of a Gold or a Diamond, and as the crown lands.
struct MedalLight {
    std::span<const UiColor> colors;
    // 0 to 1 while it crosses.
    float share = 0;
};

inline std::optional<MedalLight> medal_light(const MedalMoment &moment, double now) {
    static constexpr std::array<UiColor, 3> gold = {{
            {1, .914f, .639f, 1},
            {1, .769f, .18f, 1},
            {1, .914f, .639f, 1},
    }};
    static constexpr std::array<UiColor, 4> diamond = {{
            {.553f, 1, .851f, 1},
            {.361f, .784f, 1, 1},
            {.702f, .608f, 1, 1},
            {1, .608f, .91f, 1},
    }};
    constexpr float crown_ms = 800;
    if (moment.still()) return std::nullopt;
    const float after_crown = medal_detail::milliseconds(now, moment.crown_lands()) / crown_ms;
    if (after_crown >= 0 && after_crown < 1) return MedalLight{record_lights, after_crown};
    if (moment.hit() == MedalMoment::never || moment.held() < Medal::gold) return std::nullopt;
    const float time = medal_detail::milliseconds(now, moment.hit()) / medal_impact(moment.held()).sweep_ms;
    if (time < 0 || time >= 1) return std::nullopt;
    if (moment.held() == Medal::gold) return MedalLight{gold, time};
    return MedalLight{diamond, time};
}

}  // namespace native
