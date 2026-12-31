#pragma once
#include "hud_geometry.hpp"
#include "hud_result.hpp"
#include "medal_view.hpp"
#include "panel_look.hpp"
#include "ui_moves.hpp"
#include "ui_paragraph.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <string_view>

// Draws the finish card (web hud/result.ts, style.css #hud-endcard): the time straight over the world, and one quiet
// card under it with the medal, the place, the run's own numbers and what to press now.
namespace native {

struct ResultFrame {
    int width = 0;
    int height = 0;
    float percent = 100;
    double now = 0;
    // The bottom edge of a race's standings above it, or 0.
    float below = 0;
    // Potato graphics.
    bool plain = false;
};

// Where the card's parts stand. The time's line starts at `top`, in HUD units; everything else is in the card's em.
struct ResultLayout {
    float top = 0;
    float card_left = 0;
    // From the top of the time.
    float delta_middle = 0;
    float note_middle = 0;
    float card_top = 0;
    // From the top of the card: the middles of its lines, and where it ends.
    float status = 0;
    float stats = 0;
    float daily = 0;
    float behind = 0;
    float next = 0;
    float card_height = 0;
};

namespace result_layout_em {
// The website's .9rem in HUD units.
inline constexpr float em = 13.95f;
inline constexpr float card_width = 35.5f, side = 1.25f;
inline constexpr float time_size = 3.4f, time_baseline = 3.31f, time_line = 3.54f, short_size = 2.4f;
inline constexpr float row_size = 1.2f, row = 1.62f, note = 1.5f, card_gap = .9f;
inline constexpr float medal_height = 13.22f, first_line = 1.5f, status_step = 1.35f, small_step = 1.58f;
inline constexpr float next_step = 2.2f, bottom = 1.33f;
}  // namespace result_layout_em

inline ResultLayout
result_layout(const HudGeometry &geometry, const HudResult &result, float below, size_t status_lines) {
    using namespace result_layout_em;
    constexpr float top_share = .12f, under_race = 20;
    ResultLayout layout;
    layout.top = std::max(geometry.height * top_share, below > 0 ? below + under_race : 0);
    layout.card_left = (geometry.width - card_width * em) / 2;
    float y = time_line;
    if (result.personal_best() || result.delta() || result.record_from() != HudResult::never) {
        layout.delta_middle = y + row / 2;
        y += row;
    }
    if (result.may_be_record() && !result.medal().shown()) {
        layout.note_middle = y + note / 2;
        y += note;
    }
    layout.card_top = y + card_gap;
    float line = (result.medal().shown() ? medal_height : 0) + first_line;
    layout.status = line;
    line += status_step * float(std::max<size_t>(status_lines, 1) - 1);
    const auto add = [&](float step) {
        line += step;
        return line;
    };
    layout.stats = add(small_step);
    if (!result.daily_line.empty()) layout.daily = add(small_step);
    if (result.next.offered) {
        if (!result.next.behind.empty()) layout.behind = add(small_step);
        layout.next = add(next_step);
    }
    layout.card_height = line + bottom;
    return layout;
}

class ResultView {
public:
    using Tone = HudResult::Tone;

    // The card's bottom edge while it's up, 0 otherwise, in HUD units.
    float bottom(const HudResult &result, const ResultFrame &frame) const {
        using namespace result_layout_em;
        if (!result.visible(frame.now)) return 0;
        const HudGeometry geometry(frame.width, frame.height, frame.percent);
        const auto layout = result_layout(geometry, result, frame.below, status_lines_.count());
        return layout.top + (layout.card_top + layout.card_height) * em;
    }

    // What the time and the card cover, down to `bottom`.
    static HudRect card_box(const HudGeometry &geometry, float bottom) {
        constexpr float width = result_layout_em::card_width * result_layout_em::em;
        return {(geometry.width - width) / 2, 0, width, bottom};
    }

    // The scene goes dark on the way to a Diamond. Under everything else on the HUD.
    template <class Hud>
    static void draw_dark(Hud &hud, const HudResult &result, const ResultFrame &frame) {
        constexpr UiColor dark{.027f, .027f, .039f, .62f};
        if (frame.plain || !result.visible(frame.now)) return;
        const float share = result.medal().dark(frame.now);
        if (share <= 0) return;
        hud.overlay_begin(frame.width, frame.height, frame.percent);
        hud.overlay_dim(faded(dark, share));
        hud.overlay_end(frame.width, frame.height);
    }

    template <class Hud>
    void draw(Hud &hud, const HudResult &result, const ResultFrame &frame) {
        using namespace result_layout_em;
        if (!result.visible(frame.now)) return;
        hud.overlay_begin(frame.width, frame.height, frame.percent);
        const HudGeometry geometry(frame.width, frame.height, frame.percent);
        const PanelColors colors = panel_colors(hud);
        break_status(hud, result, frame.now);
        const auto layout = result_layout(geometry, result, frame.below, status_lines_.count());
        follow_layout(hud, result, layout, frame.now);
        const Scene scene{result, frame, colors, layout, float(frame.now - result.started())};
        hud.overlay_frame({.left = layout.card_left, .top = layout.top, .scale = em});
        draw_time(hud, scene, geometry);
        if (layout.delta_middle > 0) draw_delta(hud, scene);
        if (layout.note_middle > 0) draw_note(hud, scene);
        hud.overlay_push({.y = card_top_.value() + medal_dip(result.medal(), frame.now)});
        draw_card(hud, scene);
        hud.overlay_pop();
        if (!result.next.offered) draw_hint(hud, scene);
        if (!result.still()) draw_bursts(hud, scene);
        hud.overlay_unframe();
        hud.overlay_end(frame.width, frame.height);
    }

private:
    struct Scene {
        const HudResult &result;
        const ResultFrame &frame;
        const PanelColors &colors;
        const ResultLayout &layout;
        // Seconds since the finish.
        float age = 0;

        float since(double moment) const { return float(frame.now - moment); }

        MedalFrame medal() const { return {frame.now, result_layout_em::card_width, colors, frame.plain}; }
    };

    static constexpr float middle = result_layout_em::card_width / 2;
    static constexpr UiLabel status_label{.size = 1, .weight = UiWeight::strong, .tabular = true};

    UiMotion height_;
    UiMotion card_top_;
    uint64_t height_of_ = ~uint64_t(0);
    UiParagraph status_lines_;
    HudLabel<160> status_text_;
    HudLabel<16> rolled_;

    // The status is laid out again only when it says something else.
    template <class Hud>
    void break_status(Hud &hud, const HudResult &result, double now) {
        using namespace result_layout_em;
        const std::string_view text = now >= result.numbers_from() ? std::string_view() : result.status();
        if (text == status_text_.view()) return;
        status_text_.assign(text);
        status_lines_.lay_out(hud, status_text_.view(), status_label, (card_width - 2 * side) * (1 - 1e-3f));
    }

    // The card grows as lines arrive, and moves up when a line over it goes.
    template <class Hud>
    void follow_layout(Hud &hud, const HudResult &result, const ResultLayout &layout, double now) {
        const bool fresh = height_of_ != result.generation() || now - result.started() < result_times::card;
        height_of_ = result.generation();
        const auto follow = [&](UiMotion &motion, float target) {
            if (fresh)
                motion.jump(target);
            else
                hud.motion().aim(motion, target, ui_springs::glide);
            motion.step(hud.frame_seconds());
        };
        follow(height_, layout.card_height);
        follow(card_top_, layout.card_top);
    }

    // ---- the time

    static UiColor time_color(const Scene &scene) {
        constexpr UiColor white{1, 1, 1, 1};
        constexpr float slower = .86f, breath = .15f, breath_seconds = 1.2f;
        const auto &result = scene.result;
        if (result.rejected()) return scene.colors.faint;
        if (scene.frame.now >= result.record_from()) return record_gold;
        if (result.may_be_record() && !result.medal().shown()) {
            if (result.still()) return record_gold;
            const float phase = std::fmod(scene.age / breath_seconds, 2.f);
            const float out = ui_curves::slow_ends.at(phase < 1 ? phase : 2 - phase);
            return faded(record_gold, 1 - breath * out);
        }
        if (!result.run().counts) return scene.colors.practice;
        return result.personal_best() ? white : faded(white, slower);
    }

    // A colour for each point of the time: light crosses it, or it flashes white as it arrives.
    struct TimeInk {
        UiColor base;
        float flash = 0;
        std::optional<MedalLight> light;
        // Where the part being drawn stands in the whole time, 0 to 1.
        float from = 0;
        float to = 1;

        UiColor operator()(float along_part) const {
            constexpr UiColor white{1, 1, 1, 1};
            UiColor color = mixed(base, {white[0], white[1], white[2], base[3]}, flash);
            if (!light) return color;
            // A band as wide as .6 of the text, soft at both ends, from right to left.
            constexpr float band = .6f, starts_at = 1.3f, travels = 1.9f, soft = .2f;
            const float at = ui_moves::between(from, to, along_part);
            const float head = starts_at - travels * ui_curves::slow_ends.at(light->share);
            const float inside = (at - head) / band;
            if (inside <= 0 || inside >= 1) return color;
            const float strength = std::clamp(std::min(inside, 1 - inside) / soft, 0.f, 1.f);
            const float place = inside * float(light->colors.size() - 1);
            const auto step = std::min(size_t(place), light->colors.size() - 2);
            const auto lit = mixed(light->colors[step], light->colors[step + 1], place - float(step));
            return mixed(color, lit, strength);
        }
    };

    static std::optional<MedalLight> time_light(const Scene &scene) {
        static constexpr std::array<UiColor, 3> white = {{{1, 1, 1, 1}, {1, 1, 1, 1}, {1, 1, 1, 1}}};
        constexpr float slam_after = .22f, slam_seconds = .6f;
        if (scene.frame.plain || scene.result.still()) return std::nullopt;
        if (scene.result.medal().shown()) return medal_light(scene.result.medal(), scene.frame.now);
        const float share = (scene.since(scene.result.record_from()) - slam_after) / slam_seconds;
        if (share < 0 || share >= 1) return std::nullopt;
        return MedalLight{white, share};
    }

    // The digits spin and lock in three groups: minutes, seconds, milliseconds.
    std::string_view roll(std::string_view digits, float age, bool still) {
        rolled_.assign(digits);
        if (still || age >= result_times::locks.back()) return rolled_.view();
        constexpr float spins_per_second = 60;
        const std::array<size_t, 3> groups = {digits.find(':') + 1, digits.find('.') + 1, digits.size()};
        size_t locked = 0, lock = 0;
        for (const size_t group : groups) {
            // A time under a minute has no first group: its first tick locks the seconds.
            if (group <= locked) continue;
            if (age < result_times::locks[lock]) break;
            locked = group;
            ++lock;
        }
        const auto spin = uint32_t(age * spins_per_second);
        for (size_t i = locked; i < digits.size(); ++i)
            if (digits[i] >= '0' && digits[i] <= '9')
                rolled_.bytes[i] = char('0' + int(shard_detail::chance(spin, uint32_t(i), 9) * 10));
        return rolled_.view();
    }

    // Where the time stands on its way from the HUD's timer.
    static UiPose time_pose(const Scene &scene, const HudGeometry &geometry) {
        using namespace result_layout_em;
        constexpr float smallest = .2f;
        UiPose pose{.pivot_x = middle, .pivot_y = time_line / 2};
        if (scene.result.still()) return pose;
        const float way = 1 - spring_progress(ui_springs::pop, scene.age);
        const auto &timer = scene.result.run().timer;
        if (timer.width > 0 && timer.height > 0) {
            const float unit = 1 / geometry.scale;
            const float from = std::max(smallest, timer.height * unit / (time_line * em));
            const float x = (timer.x + timer.width / 2) * unit, y = (timer.y + timer.height / 2) * unit;
            pose.scale = 1 + (from - 1) * way;
            pose.x = ((x - scene.layout.card_left) / em - middle) * way;
            pose.y = ((y - scene.layout.top) / em - time_line / 2) * way;
        } else {
            constexpr float shows_seconds = .16f, comes_from = -.72f, starts_small = .04f;
            pose.scale = 1 - starts_small * way;
            pose.y = comes_from * way;
            pose.opacity = std::min(1.f, scene.age / shows_seconds);
        }
        return pose;
    }

    template <class Hud>
    void draw_time(Hud &hud, const Scene &scene, const HudGeometry &geometry) {
        using namespace result_layout_em;
        constexpr float quiet_lead = .4f, flash_seconds = .3f, flash_holds = .27f;
        const auto &result = scene.result;
        UiLabel label{.size = time_size, .weight = UiWeight::display, .tabular = true, .shadow = .75f};
        if (result.too_short()) {
            label.size = short_size;
            label.align = UiAlign::center;
            hud.overlay_label(middle, time_baseline, "Too short", label, time_color(scene));
            return;
        }
        HudLabel<48> whole;
        format_hud_time(whole, result.run().seconds);
        const auto [lead, digits] = split_time(whole.view());
        const auto shown = roll(digits, scene.age, result.still());
        const float lead_width = lead.empty() ? 0 : hud.overlay_label_width(lead, label);
        const float width = lead_width + hud.overlay_label_width(digits, label);
        const float left = middle - width / 2;
        TimeInk ink{.base = time_color(scene), .light = time_light(scene)};
        const bool medal_flashes = result.medal().shown() && result.medal().plan().kind == MedalKind::fresh;
        if (!result.still() && !scene.frame.plain && !medal_flashes) {
            const float time = scene.age / flash_seconds;
            if (time < 1) ink.flash = time < flash_holds ? 1 : 1 - (time - flash_holds) / (1 - flash_holds);
        }
        hud.overlay_push(time_pose(scene, geometry));
        hud.overlay_push(slam_pose(scene, middle, time_line / 2, 0));
        ink.to = lead_width / width;
        TimeInk faint = ink;
        faint.base = faded(ink.base, quiet_lead);
        if (!lead.empty()) hud.overlay_inked(left, time_baseline, lead, label, faint);
        ink.from = ink.to;
        ink.to = 1;
        hud.overlay_inked(left + lead_width, time_baseline, shown, label, ink);
        if (result.personal_best() && !result.still()) {
            const float point = left + lead_width + hud.overlay_label_width(digits.substr(0, digits.find('.')), label)
                                + hud.overlay_label_width(".", label) / 2;
            draw_ball(hud, scene, point);
        }
        hud.overlay_pop();
        hud.overlay_pop();
    }

    // "00:31.420": its empty minutes stay quiet.
    static std::pair<std::string_view, std::string_view> split_time(std::string_view time) {
        size_t digits = time.find_first_not_of('0');
        if (digits == std::string_view::npos || time.size() > 9) return {{}, time};
        if (time[digits] == ':') ++digits;
        return {time.substr(0, digits), time.substr(digits)};
    }

    // On a personal best a ball drops in as the time's own decimal point once the digits have locked.
    template <class Hud>
    static void draw_ball(Hud &hud, const Scene &scene, float point) {
        using namespace result_layout_em;
        constexpr float after = .29f, seconds = .38f, from_x = -2.6f, from_y = -.6f, top = -1.3f, shows = .04f;
        constexpr float squash_seconds = .23f, squashes_before = .01f, half = .08f;
        constexpr UiColor white{1, 1, 1, 1}, shade{0, 0, 0, .5f};
        const float time = (scene.age - after) / seconds;
        if (time <= 0) return;
        // As high over its start as `top`: up slower and slower, down faster and faster.
        const float rise = std::sqrt(from_y - top), highest_at = rise / (rise + std::sqrt(-top));
        const std::array heights = {
                UiKey{0, from_y, ui_moves::rise}, UiKey{highest_at, top, ui_moves::fall}, UiKey{1, 0}
        };
        const float x = point + time_size * from_x * (1 - std::min(1.f, time));
        const float floor = time_baseline + time_size * along(heights, std::min(1.f, time));
        constexpr std::array wide = {UiKey{0, .94f}, UiKey{.28f, 1.6f}, UiKey{.62f, .94f}, UiKey{1, 1}};
        constexpr std::array tall = {UiKey{0, 1.08f}, UiKey{.28f, .6f}, UiKey{.62f, 1.08f}, UiKey{1, 1}};
        const float squash = std::clamp((scene.age - after - seconds + squashes_before) / squash_seconds, 0.f, 1.f);
        const float across = time_size * half * along(wide, squash), up = time_size * 2 * half * along(tall, squash);
        const bool record = scene.frame.now >= scene.result.record_from();
        const float opacity = std::min(1.f, time * seconds / shows);
        const auto ball = [&](float drop, const UiColor &color) {
            const UiRect box{x - across, floor - up + drop, 2 * across, up};
            hud.overlay_shape({box, faded(color, opacity), std::min(across, up / 2)});
        };
        ball(time_size * .04f, shade);
        ball(0, record ? white : scene.colors.accent);
    }

    // ---- under the time

    // A big word stamping onto the screen: from 1.7 times its size down past it and back (web notify stamp()).
    static UiPose stamp_pose(float seconds, float x, float y) {
        constexpr float lasts = .46f;
        constexpr UiCurve hard{.2f, .9f, .3f, 1};
        constexpr std::array scale = {UiKey{0, 1.7f}, UiKey{.4f, .94f}, UiKey{.7f, 1.02f}, UiKey{1, 1}};
        constexpr std::array shown = {UiKey{0, 0}, UiKey{.4f, 1}, UiKey{1, 1}};
        const float share = hard.at(std::clamp(seconds / lasts, 0.f, 1.f));
        return {.pivot_x = x, .pivot_y = y, .scale = along(scale, share), .opacity = along(shown, share)};
    }

    // A record without a medal stamps the time itself.
    static UiPose slam_pose(const Scene &scene, float x, float y, float after) {
        const auto &result = scene.result;
        const float seconds = scene.since(result.record_from()) - after;
        if (result.still() || result.medal().shown() || seconds < 0) return {};
        UiPose pose = stamp_pose(seconds, x, y);
        // It is there already: it doesn't fade in again.
        pose.opacity = 1;
        return pose;
    }

    static std::string_view word(const Scene &scene) {
        const auto &result = scene.result;
        if (!result.medal().shown() && scene.frame.now >= result.record_from()) return "World record";
        if (!result.personal_best()) return "";
        return result.run().best ? "New PB" : "First PB";
    }

    static UiPose land_pose(const Scene &scene, double after, float comes_from) {
        constexpr float shows_seconds = .16f;
        const float seconds = scene.age - float(after);
        if (scene.result.still()) return {};
        return {.y = comes_from * (1 - spring_progress(ui_springs::pop, seconds)),
                .opacity = ui_curves::ease_out.at(seconds / shows_seconds)};
    }

    template <class Hud>
    static void draw_delta(Hud &hud, const Scene &scene) {
        using namespace result_layout_em;
        constexpr float gap = .72f, comes_from = -.36f, word_size = row_size, behind_strength = .72f;
        constexpr UiColor white{1, 1, 1, 1}, slower{1, .431f, .431f, 1};
        constexpr UiLabel word_label{.size = word_size, .weight = UiWeight::display, .shadow = .75f};
        constexpr UiLabel delta_label{.size = row_size, .weight = UiWeight::display, .tabular = true, .shadow = .75f};
        const auto &result = scene.result;
        if (!result.still() && scene.age < result_times::delta) return;
        HudLabel<32> delta;
        if (result.delta()) format_delta(delta, *result.delta());
        const auto name = word(scene);
        const float word_width = name.empty() ? 0 : hud.overlay_label_width(name, word_label);
        const float delta_width = delta.empty() ? 0 : hud.overlay_label_width(delta.view(), delta_label);
        const float between = name.empty() || delta.empty() ? 0 : gap;
        const float left = middle - (word_width + between + delta_width) / 2;
        const float baseline = scene.layout.delta_middle + hud.overlay_cap(row_size) / 2;
        hud.overlay_push(land_pose(scene, result_times::delta, comes_from));
        const float seconds = result.still() ? 1 : scene.since(result.word_from());
        if (!name.empty() && seconds > 0) {
            const bool gold = scene.frame.now >= result.record_from();
            hud.overlay_push(stamp_pose(seconds, left + word_width / 2, scene.layout.delta_middle));
            hud.overlay_label(left, baseline, name, word_label, gold ? record_gold : white);
            hud.overlay_pop();
        }
        if (!delta.empty()) {
            const bool ahead = *result.delta() < 0;
            const UiColor color = ahead ? scene.colors.gain : faded(slower, behind_strength);
            hud.overlay_label(left + word_width + between, baseline, delta.view(), delta_label, color);
        }
        hud.overlay_pop();
    }

    // "-1.020", "+1:02.500".
    static void format_delta(HudLabel<32> &label, double seconds) {
        HudLabel<24> time;
        format_short_time(time, std::llround(std::abs(seconds) * 1000));
        label.assign(seconds < 0 ? "-" : "+");
        label.append(time.view());
    }

    template <class Hud>
    static void draw_note(Hud &hud, const Scene &scene) {
        constexpr float comes_from = -.24f;
        constexpr UiLabel label{.size = 1, .weight = UiWeight::strong, .align = UiAlign::center, .shadow = .75f};
        if (!scene.result.still() && scene.age < result_times::note) return;
        hud.overlay_push(land_pose(scene, result_times::note, comes_from));
        const float baseline = scene.layout.note_middle + hud.overlay_cap(label.size) / 2;
        hud.overlay_label(middle, baseline, "Faster than the world record. Checking it…", label, record_gold);
        hud.overlay_pop();
    }

    // ---- the card

    template <class Hud>
    void draw_card(Hud &hud, const Scene &scene) const {
        using namespace result_layout_em;
        constexpr float fades_seconds = .26f, comes_from = .36f, radius = .74f;
        constexpr UiColor fill{.047f, .047f, .059f, .86f};
        const float in = scene.result.still()
                                 ? 1
                                 : ui_curves::slow_end.at((scene.age - float(result_times::card)) / fades_seconds);
        if (in <= 0) return;
        hud.overlay_push({.y = comes_from * (1 - in), .opacity = in});
        hud.overlay_shape({{0, 0, card_width, height_.value()}, fill, radius});
        if (scene.result.medal().shown()) draw_medal(hud, scene.result.medal(), scene.medal());
        draw_status(hud, scene);
        // A line that is new shows as the card reaches it.
        const auto reached = [&](float line, const auto &draw_line) {
            constexpr float before = .35f, over = .9f;
            const float share = (height_.value() - line - before) / over;
            if (line <= 0 || share <= 0) return;
            hud.overlay_push({.opacity = std::min(1.f, share)});
            draw_line();
            hud.overlay_pop();
        };
        const auto &layout = scene.layout;
        reached(layout.stats, [&] { draw_stats(hud, scene); });
        reached(layout.daily, [&] { draw_small(hud, scene, layout.daily, scene.result.daily_line.view()); });
        reached(layout.behind, [&] { draw_small(hud, scene, layout.behind, scene.result.next.behind.view()); });
        reached(layout.next, [&] { draw_next(hud, scene); });
        hud.overlay_pop();
    }

    template <class Hud>
    static void draw_small(Hud &hud, const Scene &scene, float line, std::string_view text) {
        constexpr UiLabel label{.size = .9f, .weight = UiWeight::strong, .tabular = true};
        const float baseline = line + hud.overlay_cap(label.size) / 2;
        hud.overlay_label(result_layout_em::side, baseline, text, label, scene.colors.dim);
    }

    template <class Hud>
    void draw_status(Hud &hud, const Scene &scene) const {
        using namespace result_layout_em;
        const auto &result = scene.result;
        if (scene.frame.now >= result.numbers_from()) {
            draw_numbers(hud, scene);
            return;
        }
        constexpr UiColor quiet{1, 1, 1, .55f};
        const UiColor color = result.tone() == Tone::bad        ? scene.colors.loss
                              : result.tone() == Tone::checking ? record_gold
                              : result.tone() == Tone::waiting  ? scene.colors.dim
                                                                : quiet;
        const float baseline = scene.layout.status + hud.overlay_cap(status_label.size) / 2;
        for (size_t i = 0; i < status_lines_.count(); ++i) {
            const auto text = status_lines_.line(status_text_.view(), i);
            hud.overlay_label(side, baseline + status_step * float(i), text, status_label, color);
        }
    }

    // "Map rank #16 → #3   +120 points   +450 XP": the place stamps, the other two count up.
    template <class Hud>
    static void draw_numbers(Hud &hud, const Scene &scene) {
        constexpr float gap = 1.2f;
        constexpr UiLabel strong{.size = 1, .weight = UiWeight::display, .tabular = true};
        const auto &result = scene.result;
        const float baseline = scene.layout.status + hud.overlay_cap(status_label.size) / 2;
        float x = result_layout_em::side;
        const auto say = [&](std::string_view text, const UiLabel &label, const UiColor &color) {
            x += hud.overlay_label(x, baseline, text, label, color);
        };
        HudLabel<48> number;
        if (result.rank()) {
            say("Map rank ", status_label, scene.colors.dim);
            if (result.rank_before()) {
                number.format("#%u → ", result.rank_before());
                say(number.view(), status_label, scene.colors.dim);
            }
            x += draw_rank(hud, scene, x, baseline);
            if (!result.rank_before() && result.rank_of()) {
                number.format(" of %u", result.rank_of());
                say(number.view(), status_label, scene.colors.dim);
            }
        } else
            say("Verified", status_label, scene.colors.dim);
        const auto counted = [&](unsigned total, unsigned shown, std::string_view unit) {
            if (!total) return;
            x += gap;
            number.format("+%u", shown);
            say(number.view(), strong, scene.colors.accent);
            say(unit, status_label, scene.colors.dim);
        };
        counted(result.points(), result.points_shown(scene.frame.now), " points");
        counted(result.xp(), result.xp_shown(scene.frame.now), " XP");
    }

    // The place, and a ring around one of the first ten. How wide it is.
    template <class Hud>
    static float draw_rank(Hud &hud, const Scene &scene, float x, float baseline) {
        constexpr unsigned top_places = 10;
        constexpr float ring_seconds = .65f, ring_from = .8f, ring_to = 2.6f, ring_shown = .8f, ring_edge = .12f;
        constexpr UiLabel label{.size = 1, .weight = UiWeight::display, .tabular = true};
        const auto &result = scene.result;
        HudLabel<16> place;
        place.format("#%u", result.rank());
        const float width = hud.overlay_label_width(place.view(), label), line = scene.layout.status;
        const float since = scene.since(result.numbers_from());
        const float ring = (since - float(result_times::ring)) / ring_seconds;
        const bool rings = result.rank() <= top_places && result.record_from() == HudResult::never && !result.still();
        if (rings && ring >= 0 && ring < 1) {
            const float share = ui_curves::ease_out.at(ring);
            const float radius = width / 2 * ui_moves::between(ring_from, ring_to, share);
            const UiColor color = faded(scene.colors.gain, ring_shown * (1 - share));
            hud.overlay_ring(x + width / 2, line, radius, ring_edge, color);
        }
        const float stamped = result.still() ? 1 : since - float(result_times::rank);
        hud.overlay_push(stamp_pose(stamped, x + width / 2, line));
        hud.overlay_label(x, baseline, place.view(), label, scene.colors.gain);
        hud.overlay_pop();
        return width;
    }

    // The run's own numbers, quietly.
    template <class Hud>
    static void draw_stats(Hud &hud, const Scene &scene) {
        constexpr float gap = .99f, shortest_played = 60;
        constexpr UiLabel number_label{.size = .9f, .weight = UiWeight::strong, .tabular = true};
        constexpr UiLabel word_label{.size = .9f, .weight = UiWeight::body};
        const auto &run = scene.result.run();
        const float baseline = scene.layout.stats + hud.overlay_cap(number_label.size) / 2;
        float x = result_layout_em::side;
        HudLabel<24> number;
        const auto say = [&](std::string_view unit) {
            x += hud.overlay_label(x, baseline, number.view(), number_label, scene.colors.dim);
            x += hud.overlay_label(x, baseline, unit, word_label, scene.colors.faint) + gap;
        };
        number.format("%u", run.jumps);
        say(run.jumps == 1 ? " jump" : " jumps");
        if (!run.tool_strafed) {
            number.format("%u", run.strafes);
            say(run.strafes == 1 ? " strafe" : " strafes");
            number.format("%.1f%%", double(run.sync));
            say(" sync");
        }
        if (run.attempts) {
            number.format("%u", run.attempts);
            say(run.attempts == 1 ? " attempt" : " attempts");
        }
        if (run.played_seconds >= shortest_played) {
            const auto minutes = unsigned(run.played_seconds / 60);
            if (minutes >= 60)
                number.format("%uh %um", minutes / 60, minutes % 60);
            else
                number.format("%um", minutes);
            say(" played");
        }
    }

    // Go again and the next map, side by side, each with its key.
    template <class Hud>
    static void draw_next(Hud &hud, const Scene &scene) {
        using namespace result_layout_em;
        constexpr float key_size = .86f, key_height = 1.72f, key_side = .52f, key_least = 1.72f, after_key = .6f;
        constexpr float between = 2, name_size = 1.06f, raised = .13f, radius = .23f;
        constexpr UiLabel key_label{.size = key_size, .weight = UiWeight::strong, .align = UiAlign::center};
        constexpr UiLabel name_label{.size = name_size, .weight = UiWeight::strong};
        const auto &next = scene.result.next;
        const float line = scene.layout.next;
        float x = side;
        const auto way = [&](std::string_view key, std::string_view name) {
            const float width = std::max(key_least, hud.overlay_label_width(key, key_label) + 2 * key_side);
            const UiRect box{x, line - key_height / 2, width, key_height};
            hud.overlay_shape({box, faded(scene.colors.text, raised), radius});
            hud.overlay_label(x + width / 2, line + hud.overlay_cap(key_size) / 2, key, key_label, scene.colors.text);
            x += width + after_key;
            x += hud.overlay_label(x, line + hud.overlay_cap(name_size) / 2, name, name_label, scene.colors.text);
        };
        if (!scene.result.restart_key.empty()) {
            way(scene.result.restart_key.view(), "Go again");
            x += between;
        }
        if (next.name.empty()) return;
        way("Enter", next.name.view());
        const UiColor tier{next.tier_color[0], next.tier_color[1], next.tier_color[2], 1};
        hud.overlay_label(
                x + name_size * .3f, line + hud.overlay_cap(name_size) / 2, next.tier.view(), name_label, tier
        );
    }

    template <class Hud>
    void draw_hint(Hud &hud, const Scene &scene) const {
        constexpr float under = 1.2f, fades_seconds = .4f, strength = .9f;
        constexpr UiLabel label{.size = .86f, .weight = UiWeight::strong, .align = UiAlign::center, .shadow = .9f};
        const float shown = std::min(1.f, (scene.age - float(result_times::hint)) / fades_seconds);
        if (shown <= 0 || scene.result.restart_key.empty()) return;
        HudLabel<48> text;
        text.assign(scene.result.restart_key.view());
        text.append(" to go again");
        const float line = card_top_.value() + height_.value() + under;
        const float baseline = line + hud.overlay_cap(label.size) / 2;
        hud.overlay_label(middle, baseline, text.view(), label, {1, 1, 1, strength * shown});
    }

    // ---- over everything

    template <class Hud>
    void draw_bursts(Hud &hud, const Scene &scene) const {
        const auto &result = scene.result;
        if (result.medal().shown()) {
            hud.overlay_push({.y = card_top_.value()});
            draw_medal_shards(hud, result.medal(), scene.medal());
            hud.overlay_pop();
            return;
        }
        // A record without a medal: gold leaves the time itself.
        constexpr double after = .12;
        if (result.record_from() == HudResult::never || scene.frame.plain) return;
        const UiShardBurst burst{
                .count = 70,
                .colors = record_lights,
                .power = .72f,
                .size = .011f,
                .unit = 2 * result_layout_em::card_width,
                .x = middle,
                .y = result_layout_em::time_line / 2,
                .seed = 3,
        };
        draw_shards(hud, burst, scene.since(result.record_from() + after));
    }
};

}  // namespace native
