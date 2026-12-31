#include "hud_frame.hpp"
#include "practice_controller.hpp"
#include "mouse_diagnostics.hpp"
#include "diagnostics_report.hpp"
#include "run_timing.hpp"
#include "replay_player.hpp"
#include "room_state.hpp"
#include "room_modes.hpp"
#include "leave_hold.hpp"
#include "start_point.hpp"
#include <algorithm>
#include <chrono>
#include <cstdio>

namespace native {
namespace {

constexpr double nanoseconds_per_second = 1e9;
constexpr float overlay_scale_percent = 100;
constexpr float diagnostic_left_px = 16;
constexpr float diagnostic_text_left_px = 24;
constexpr float mouse_top_px = 40;
constexpr float mouse_text_top_px = 48;
constexpr float mouse_width_px = 730;
constexpr float frame_top_px = 74;
constexpr float frame_text_top_px = 82;
constexpr float frame_width_px = 1180;
constexpr float row_height_px = 32;
constexpr float diagnostic_font_px = 14;
constexpr size_t mouse_label_bytes = 220;
constexpr size_t frame_label_bytes = 320;
constexpr std::array<float, 4> diagnostic_background{.02f, .02f, .025f, .85f};
constexpr std::array<float, 4> diagnostic_text_color{1, 1, 1, 1};

double epoch_ms() {
    return std::chrono::duration<double, std::milli>(std::chrono::system_clock::now().time_since_epoch()).count();
}

// The whole HUD is one draw, whatever is on screen.
class HudDrawing {
    NativeHud &hud_;

public:
    HudDrawing(NativeHud &hud, int width, int height, double seconds, bool reduced_motion) : hud_(hud) {
        hud_.frame_begin(width, height, seconds, reduced_motion);
    }

    ~HudDrawing() { hud_.frame_end(); }

    HudDrawing(const HudDrawing &) = delete;
    HudDrawing &operator=(const HudDrawing &) = delete;
};

}  // namespace

void HudFrame::draw() const {
    BhCmd shown{};
    bh_last_command(core, &shown);
    if (watched_command) shown = *watched_command;
    BhWeaponReport weapon{};
    bh_weapon_report(core, &weapon);
    if (!visible) return;
    const HudDrawing drawing(hud, width, height, steady_seconds, reduced_motion);
    if (layout_editor.active()) {
        draw_layout_editor();
        return;
    }
    if (prefs.hud) ResultView::draw_dark(hud, hud.result, result_frame());
    draw_status(shown, weapon);
    draw_diagnostics();
    draw_playback();
    draw_chat();
    draw_panels();
    draw_notifications();
}

// Every element with sample values, at the layout being edited, under the editor's outlines and bar.
void HudFrame::draw_layout_editor() const {
    if (layout_editor.take_preview()) hud.preferences(layout_editor.working_settings());
    hud.set_editing(true);
    draw_hud_demo(hud, layout_demo, width, height, prefs.hud_scale, map_id, display_style, display_fps);
    hud.set_editing(false);
    layout_editor.draw(hud, width, height, display_scale, layout_editor_key);
}

// Your own items or the replay's, or those of the player you watch, who is on the same map.
void HudFrame::count_items() const {
    const BhItems items = items_of(core);
    auto &watched = hud.extras.watched;
    if (!watched.on) return hud.items.follow(items, curr.tick, hud.movement.tick_interval);
    hud.items.show({items.kind, watched.items_have, watched.items_of}, std::exchange(watched.item_landed, false));
}

void HudFrame::draw_status(const BhCmd &shown, const BhWeaponReport &weapon) const {
    count_items();
    hud.set_result_up(prefs.hud && hud.result.visible(result_frame().now));
    hud.draw(
            width,
            height,
            state,
            display_run,
            shown,
            map_id,
            display_style,
            shown_notice,
            display_fps,
            prefs.hud && (!viewer.active || viewer.hud),
            prefs.crosshair && !free_camera,
            viewer.active && !viewer.ui_shown,
            weapon,
            prefs.jump_stats ? hud.ssj_line() : std::string_view(),
            feedback.ssj_gain,
            prefs.strafe_trainer ? feedback.strafe_reading : std::nullopt,
            prefs.strafe_trainer_hints,
            &hud_layout,
            prefs.hud_scale,
            &practice,
            gauntlet_line,
            gauntlet_delta,
            gauntlet_good,
            std::max(leave_hold.progress(epoch_ms()), restart_guard.progress(epoch_ms())),
            prefs.show_pos,
            view_pitch,
            view_yaw
    );
}

void HudFrame::draw_diagnostics() const {
    if (prefs.mouse_diagnostics && !viewer.active) {
        const auto &m = mouse_diagnostics.last;
        char label[mouse_label_bytes];
        std::snprintf(
                label,
                sizeof(label),
                "%s %.0f/s | jitter %.2f ms | age %.2f/%.2f ms | pump %.2f ms",
                mouse_diagnostics.backend,
                m.events_per_second,
                m.timestamp_jitter_ms,
                m.average_age_ms,
                m.max_age_ms,
                m.max_pump_ms
        );
        hud.overlay_begin(width, height, overlay_scale_percent);
        hud.overlay_rect(diagnostic_left_px, mouse_top_px, mouse_width_px, row_height_px, diagnostic_background);
        hud.overlay_text(
                diagnostic_text_left_px,
                mouse_text_top_px,
                m.seconds ? label : "Mouse diagnostics: move continuously for a sample",
                diagnostic_font_px,
                diagnostic_text_color
        );
        char frame_line[frame_label_bytes];
        native::format_frame_line(frame_diagnostics.last(), frame_line, sizeof(frame_line));
        hud.overlay_rect(diagnostic_left_px, frame_top_px, frame_width_px, row_height_px, diagnostic_background);
        hud.overlay_text(
                diagnostic_text_left_px, frame_text_top_px, frame_line, diagnostic_font_px, diagnostic_text_color
        );
        hud.overlay_end(width, height);
    }
}

void HudFrame::draw_playback() const {
    if (viewer.active && !viewer.ui_shown && !chat.active && !video_preparing) {
        native::draw_replay_controls(
                hud,
                width,
                height,
                native::HudGeometry(width, height, overlay_scale_percent).scale,
                viewer.controls,
                curr.tick,
                viewer.session.range.to,
                viewer.session.range.tick_interval,
                viewer.paused,
                viewer.speed,
                viewer.camera.mode,
                viewer.seeker.seeking()
        );
    }
}

void HudFrame::draw_chat() const {
    if (chat.active || prefs.hud)
        hud.draw_chat(width, height, prefs.hud_scale, chat, epoch_ms() / milliseconds_per_second);
    if (voice_chat && prefs.hud) {
        const std::array<HudRect, 2> taken{hud.drawn_bounds("keys"), hud.drawn_bounds("chat")};
        hud.voice.draw(
                hud,
                {width, height, prefs.hud_scale, steady_seconds},
                voice_chat->rows(),
                voice_chat->line(epoch_ms()),
                room.display(),
                taken
        );
    }
}

void HudFrame::draw_panels() const {
    const bool board_open = scoreboard && !chat.active;
    // Closed too: the board leaves the screen by itself and notices who finishes meanwhile.
    hud.scoreboard(
            width,
            height,
            prefs.hud_scale,
            room.display(),
            steady_seconds,
            epoch_ms(),
            run_state,
            active_style,
            board_open
    );
    draw_menu(board_open);
}

// The one numbered menu on screen: the one the digit keys belong to, in the order client.cpp reads them.
bool HudFrame::fill_menu(MenuContent &content) const {
    if (copy_start && copy_start->open())
        copy_start->fill(content);
    else if (race_picker.step != RacePicker::Step::closed)
        race_picker.fill(content);
    else if (spectate_picker.open())
        spectate_picker.fill(content);
    else if (look_menu && look_menu->open())
        look_menu->fill(content);
    else if (chat.active)
        return false;
    else if (gun_menu.open)
        gun_menu.fill(content, weapon_menu_context);
    else if (trigger_menu.open)
        trigger_menu.fill(content, hud.preferences().triggers_visible, hud.preferences().clips_visible);
    else if (fill_race_challenge(content, room_modes.display(), epoch_ms()))
        return true;
    else if (fill_vote(content, room.vote_display, room.display().count, epoch_ms()))
        return true;
    else if (practice.menu_open)
        fill_checkpoint_menu(content, practice, prefs.practice_keep_velocity);
    else
        return false;
    return true;
}

void HudFrame::draw_menu(bool board_open) const {
    const bool open = !board_open && fill_menu(hud.menu.draft());
    hud.menu.draw(
            hud, {width, height, prefs.hud_scale, steady_seconds, menu_pointer}, open ? &hud.menu.draft() : nullptr
    );
}

// The race the player is in: a duel, or the room's.
void HudFrame::fill_race_screen(RaceContent &content, double epoch) const {
    const auto &duel = room_modes.display();
    if (duel.state == RaceDisplay::State::none) {
        fill_room_race(content, room_modes.room_race_display(), epoch);
        return;
    }
    const auto opponent = race_opponent_live<BhRunState>(room, duel, steady_seconds, epoch);
    fill_race(content, duel, epoch, opponent.view());
}

// What the room's band says: the map change first, then the race that is about to start.
bool HudFrame::fill_band(BandContent &band, double epoch) const {
    if (room.fill_change(band, epoch)) return true;
    if (!prefs.hud) return false;
    return fill_race_band(band, room_modes.display()) || fill_room_race_band(band, room_modes.room_race_display());
}

ResultFrame HudFrame::result_frame() const {
    return {.width = width,
            .height = height,
            .percent = prefs.hud_scale,
            .now = double(SDL_GetTicksNS()) / nanoseconds_per_second,
            .plain = prefs.potato};
}

void HudFrame::draw_notifications() const {
    const float percent = prefs.hud_scale;
    const double seconds = double(SDL_GetTicksNS()) / nanoseconds_per_second, epoch = epoch_ms();
    const HudGeometry geometry(width, height, percent);
    float race_bottom = 0, card_bottom = 0;
    if (prefs.hud) {
        // A race's standings sit at the top; the end card and notices step down under them.
        RaceContent race;
        fill_race_screen(race, epoch);
        race_bottom = race_result_bottom(race, geometry.height);
        ResultFrame card = result_frame();
        card.below = race_bottom;
        hud.result_card.draw(hud, hud.result, card);
        card_bottom = hud.result_card.bottom(hud.result, card);
        hud.notices.draw(hud, {width, height, percent, seconds, race_bottom, card_bottom}, hud.toasts);
        // A record's band takes the race line's place while the end card is up.
        if (card_bottom > 0 && hud.bands.record_up()) race.line_count = 0;
        hud.race.draw(hud, {width, height, percent, seconds, card_bottom}, race);
        SpectatorBar bar = spectator_bar;
        bar.seconds = steady_seconds;
        hud.spectator_bar.draw(hud, width, height, percent, bar);
        draw_corner_pops(hud, width, height, percent, seconds, ResultView::card_box(geometry, card_bottom));
    }
    BandContent band;
    const bool band_up = fill_band(band, epoch);
    if (!prefs.hud) hud.bands.clear();
    hud.bands.draw(hud, {width, height, percent, seconds, race_bottom, card_bottom}, band_up ? &band : nullptr);
}

}  // namespace native
