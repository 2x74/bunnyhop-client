#include "preferences.hpp"
#include "settings.hpp"
#include <nlohmann/json.hpp>
#include <algorithm>

namespace native {
Preferences Preferences::from_settings(const nlohmann::json &settings) {
    Preferences preferences;
    preferences.sensitivity = settings.at("sensitivity").get<double>();
    for (const auto &style : styles) {
        const double own = settings.value(style_sensitivity_key(style), 0.);
        if (own > 0) preferences.style_sensitivity[style] = own;
    }
    preferences.m_yaw = settings.at("mYaw").get<double>();
    preferences.m_pitch = settings.at("mPitch").get<double>();
    preferences.show_pos = settings.at("showPos").get<int>();
    preferences.vertical_sensitivity = settings.at("verticalSensitivity").get<double>();
    preferences.separate_vertical = settings.at("separateVertical").get<bool>();
    preferences.invert_y = settings.at("invertY").get<bool>();
    preferences.input_backend = input_backend_choice(settings.value("inputBackend", std::string("auto")));
    preferences.timed_input = settings.value("timedInput", true);
    preferences.mouse_diagnostics = settings.at("mouseDiagnostics").get<bool>();
    preferences.limit_queued_frames = settings.at("limitQueuedFrames").get<bool>();
    preferences.low_latency_mode = settings.value("lowLatencyMode", std::string("off"));
    preferences.reflex_flash = settings.value("reflexFlash", false);
    preferences.vsync = settings.at("vsync").get<bool>();
    preferences.fps_limit = settings.at("fpsLimit").get<int>();
    preferences.fov = settings.at("fov").get<float>();
    preferences.hud_scale = settings.at("hudScale").get<float>();
    preferences.hud = settings.at("hud").get<bool>();
    preferences.crosshair = settings.at("crosshair").get<bool>();
    preferences.viewmodel = settings.at("viewmodel").get<bool>();
    preferences.source_look = settings.at("sourceLook").get<bool>();
    preferences.jump_stats = settings.at("jumpStats").get<bool>();
    preferences.strafe_trainer = strafe_trainer_enabled(settings);
    preferences.strafe_trainer_hints = settings.at("strafeTrainerHints").get<bool>();
    preferences.practice_keep_velocity = settings.at("practiceKeepVelocity").get<bool>();
    preferences.practice_keep_checkpoints = settings.at("practiceKeepCheckpoints").get<bool>();
    preferences.hold_restart = settings.at("holdRestart").get<bool>();
    preferences.hold_restart_after_minutes = settings.at("holdRestartAfter").get<int>();
    preferences.potato = settings.at("graphicsPotato").get<bool>();
    preferences.show_hop_fx = settings.at("showHopFx").get<bool>();
    preferences.show_players = settings.at("showPlayers").get<bool>();
    preferences.first_person_robe = settings.at("firstPersonRobe").get<bool>();
    preferences.show_ghost = settings.value("showGhost", true);
    preferences.ghost_opacity = settings.value("ghostOpacity", .4f);
    preferences.ghost_near_fade = settings.value("ghostNearFade", true);
    preferences.ghost_tag = settings.value("ghostTag", true);
    const auto compare = settings.value("ghostCompare", std::string("auto"));
    preferences.ghost_compare =
            compare == "auto" ? native_render::GhostSource::none : native_render::ghost_source(compare);
    preferences.capture_pb_screenshots = settings.value("capturePbScreenshots", false);
    preferences.always_on_top = settings.value("alwaysOnTop", false);
    preferences.remember_window_bounds = settings.value("rememberWindowBounds", true);
    return preferences;
}

double Preferences::sensitivity_in(const std::string &style) const {
    const auto own = style_sensitivity.find(style);
    if (own == style_sensitivity.end()) return sensitivity;
    constexpr double lowest = .01, highest = 100, css_yaw = .022;
    const double low = std::max(lowest, lowest * css_yaw / m_yaw);
    const double high = std::min(highest, highest * css_yaw / m_yaw);
    return std::min(high, std::max(low, own->second));
}
}  // namespace native
