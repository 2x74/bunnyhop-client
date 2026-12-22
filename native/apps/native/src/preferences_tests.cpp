#include "preferences.hpp"
#include "input_binds.hpp"
#include "settings.hpp"
#include <cassert>
#include <cmath>
#include <iostream>
#include <set>

namespace {
void preference_changes() {
    const auto original = native::default_settings();
    auto settings = original;
    auto cached = native::Preferences::from_settings(settings);
    settings = native::patch_settings(
            settings,
            {{"fov", 110},
             {"hudScale", 175},
             {"sensitivity", 1.25},
             {"practiceKeepVelocity", false},
             {"showGhost", false},
             {"ghostOpacity", .25},
             {"mouseDiagnostics", true},
             {"fpsLimit", 144},
             {"holdRestart", true}}
    );
    assert(cached.fov == 90 && cached.hud_scale == 100 && cached.sensitivity == 2);
    assert(cached.practice_keep_velocity && cached.show_ghost && !cached.mouse_diagnostics);
    cached = native::Preferences::from_settings(settings);
    assert(cached.fov == 110 && cached.hud_scale == 175 && cached.sensitivity == 1.25);
    assert(!cached.practice_keep_velocity && !cached.show_ghost && cached.ghost_opacity == .25f);
    assert(cached.mouse_diagnostics && cached.hold_restart && cached.fps_limit == 144);
    assert(cached.input_backend == native::InputBackendChoice::automatic);
    for (const auto *choice : {"auto", "sdl", "raw"}) {
        const auto changed = native::patch_settings(original, {{"inputBackend", choice}});
        assert(native::Preferences::from_settings(changed).input_backend == native::input_backend_choice(choice));
    }
    bool rejected = false;
    try {
        native::patch_settings(original, {{"inputBackend", "unknown"}});
    } catch (const std::runtime_error &) {
        rejected = true;
    }
    assert(rejected);
    auto layout = original.at("hudLayoutWeb");
    layout["strafeTrainer"]["on"] = true;
    const auto trainer = native::patch_settings(original, {{"hudLayoutWeb", layout}});
    assert(trainer.at("strafeTrainer") == true);
    assert(native::Preferences::from_settings(trainer).strafe_trainer);
    const auto hidden = native::patch_settings(trainer, {{"strafeTrainer", false}});
    assert(!native::Preferences::from_settings(hidden).strafe_trainer);
    const auto old_layout = native::patch_settings(trainer, {{"hudLayoutWeb", native::Json::object()}});
    assert(native::Preferences::from_settings(old_layout).strafe_trainer);
    assert(original == native::default_settings());
    assert(native::patch_settings(original, settings) == settings);
}

// A style without a sensitivity of its own follows Sensitivity; one with its own keeps it, at any m_yaw.
void style_sensitivity() {
    const auto original = native::default_settings();
    assert(original.at("styleSensWonly") == 0 && original.at("styleSensHsw") == 0);
    auto settings = native::patch_settings(original, {{"sensitivity", 1.5}, {"styleSensWonly", 3.25}});
    auto prefs = native::Preferences::from_settings(settings);
    assert(prefs.sensitivity_in("autohop") == 1.5 && prefs.sensitivity_in("wonly") == 3.25);
    settings = native::patch_settings(settings, {{"sensitivity", 2.5}});
    prefs = native::Preferences::from_settings(settings);
    assert(prefs.sensitivity_in("autohop") == 2.5 && prefs.sensitivity_in("wonly") == 3.25);
    // The box's range at a custom m_yaw, as the website clamps it.
    prefs = native::Preferences::from_settings(
            native::patch_settings(settings, {{"mYaw", .044}, {"styleSensWonly", 80}, {"styleSensHsw", .001}})
    );
    assert(std::abs(prefs.sensitivity_in("wonly") - 50) < 1e-9 && prefs.sensitivity_in("hsw") == .01);
    prefs = native::Preferences::from_settings(native::patch_settings(settings, {{"styleSensWonly", 0}}));
    assert(prefs.sensitivity_in("wonly") == 2.5);
    bool rejected = false;
    try {
        native::patch_settings(original, {{"styleSensWonly", 101}});
    } catch (const std::runtime_error &) {
        rejected = true;
    }
    assert(rejected);
}

void bind_changes() {
    native::BindTable table;
    const nlohmann::json binds = {
            {"forward", {"KeyW"}},
            {"attack", {"KeyW", "Mouse1"}},
            {"jump", {"Space", "MouseWheel", "MWheelUp"}},
            {"hideUi", {"KeyH"}},
            {"viewmodel", {"KeyH"}},
            {"inspect", {"Mouse2"}}
    };
    table.rebuild(binds);
    const std::set<std::string> keys = {"KeyW", "Space"};
    assert(table.held(keys) == (native::forward | native::attack | native::jump));
    assert(table.of("MouseWheel") == 0 && table.of("MWheelUp") == 0);
    assert(table.held_action("forward", keys) && !table.held_action("inspect", keys));
    assert(table.is_bound("jump", "MWheelUp") && !table.is_bound("jump", "MWheelDown"));
    assert(table.custom_mouse_binding("Mouse2") && !table.custom_mouse_binding("Mouse1"));
    // A key can toggle two settings. The first toggle can rebuild the table;
    // both actions must still run, in the same order as the original JSON.
    const auto event_binds = table.snapshot();
    std::vector<std::string> actions;
    for (const auto &binding : *event_binds) {
        if (std::find(binding.codes.begin(), binding.codes.end(), "KeyH") == binding.codes.end()) continue;
        actions.push_back(binding.action);
        table.rebuild({{"forward", {"KeyZ"}}});
    }
    assert((actions == std::vector<std::string>{"hideUi", "viewmodel"}));
    assert(table.of("KeyW") == 0 && table.of("KeyZ") == native::forward);
    assert(!table.held_action("forward", keys));
}
}  // namespace

int main() {
    preference_changes();
    style_sensitivity();
    bind_changes();
    std::cout << "Typed settings snapshots, bind reloads, shared keys and wheel binds passed\n";
}
