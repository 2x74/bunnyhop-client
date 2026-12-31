#pragma once
#include <nlohmann/json.hpp>
#include "input_backend_choice.hpp"
#include "native_cosmetics.hpp"
#include <map>
#include <string>

namespace native {
// Built from validated settings when they change. JSON remains the persisted/menu form.
struct Preferences {
    double sensitivity;
    // The styles with a sensitivity of their own (Settings -> Mouse -> Own sensitivity for this style).
    std::map<std::string, double> style_sensitivity;
    double m_yaw;
    double m_pitch;
    int show_pos;
    double vertical_sensitivity;
    bool separate_vertical;
    bool invert_y;
    bool timed_input;
    bool mouse_diagnostics;
    InputBackendChoice input_backend;
    bool limit_queued_frames;
    std::string low_latency_mode;
    bool reflex_flash;
    bool vsync;
    int fps_limit;
    float fov;
    float hud_scale;
    bool hud;
    bool crosshair;
    bool viewmodel;
    bool source_look;
    bool jump_stats;
    bool strafe_trainer;
    bool strafe_trainer_hints;
    bool practice_keep_velocity;
    bool practice_keep_checkpoints;
    bool hold_restart;
    int hold_restart_after_minutes;
    // Other players' hop effects (cl_hopfx) and your Robe's sleeves in first person (cl_firstpersonrobe).
    bool show_hop_fx;
    // Potato graphics: the HUD goes without lights too.
    bool potato;
    // Off hides everyone else in a room.
    bool show_players;
    bool first_person_robe;
    bool show_ghost;
    float ghost_opacity;
    bool ghost_near_fade;
    bool ghost_tag;
    native_render::GhostSource ghost_compare;
    bool capture_pb_screenshots;
    bool always_on_top;
    bool remember_window_bounds;

    // What `style` is played at, within the turn speeds the Sensitivity box allows (web mouse-settings.ts).
    double sensitivity_in(const std::string &style) const;
    static Preferences from_settings(const nlohmann::json &settings);
};
}  // namespace native
