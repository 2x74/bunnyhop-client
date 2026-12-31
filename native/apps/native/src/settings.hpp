#pragma once
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cmath>
#include <cctype>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <set>
#include <stdexcept>
#include <string>
#include "window_settings.hpp"
#include "hud_geometry.hpp"
#include "hud_items_place.hpp"
#if __has_include("graphics_settings.hpp")
#include "graphics_settings.hpp"
#endif
#include "announcer.hpp"
#include "atomic_replace.hpp"

namespace native {
using Json = nlohmann::json;
inline const std::set<std::string> styles = {
        "autohop",
        "legit",
        "scroll",
        "wonly",
        "sideways",
        "hsw",
        "lowgrav",
        "segmented",
        "autostrafe",
        "infinite",
        "backwards",
        "adonly",
        "slowmo",
        "tas"
};

// The settings key of a style's own sensitivity (web prefs.styleSens): "styleSensWonly". 0 is the same as Sensitivity.
inline std::string style_sensitivity_key(const std::string &style) {
    auto key = "styleSens" + style;
    constexpr size_t prefix = 9;
    key[prefix] = char(std::toupper(static_cast<unsigned char>(key[prefix])));
    return key;
}

// EZ Scroll ("legit") and Legit Scroll ("scroll"): every hop is a timed press, so
// perfect-hop feedback means something. With autohop every hop is perfect.
inline bool scroll_style(const std::string &style) {
    return style == "legit" || style == "scroll";
}

inline Json default_hud_layout_web() {
    const auto place = [](bool on, unsigned anchor, double x, double y, double scale = 1) {
        return Json{{"on", on}, {"a", anchor}, {"x", x}, {"y", y}, {"s", scale}};
    };
    return {{"speed", place(true, 7, 0, -.262)},
            {"timer", place(true, 7, 0, -.22)},
            {"split", place(true, 7, .072, -.222, .9)},
            {"track", place(true, 7, 0, -.31, .85)},
            {"stage", place(true, 7, 0, -.165)},
            {"stats", place(true, 7, 0, -.19)},
            {"sync", place(false, 7, 0, -.135)},
            {"keys", place(true, 4, 0, .115)},
            {"ghostKeys", place(false, 4, .085, .115, .8)},
            {"graph", place(false, 6, .015, -.03)},
            {"jumpStats", place(false, 4, 0, -.06)},
            {"startPre", place(false, 7, -.075, -.262)},
            {"strafeOffsets", place(false, 4, 0, -.13, .85)},
            {"firstJump", place(false, 4, 0, -.104, .85)},
            {"longJump", place(false, 4, 0, -.185)},
            {"map", place(true, 0, .012, .016)},
            {"pb", place(true, 2, -.012, .016)},
            {"fps", place(false, 0, .012, .045)},
            {"chat", place(true, 6, .012, -.2)},
            {"strafeTrainer", place(false, 1, 0, .22, 1.15)},
            {"ammo", place(true, 8, -.014, -.022)},
            {"spectators", place(true, 3, .012, -.06)},
            {"practice", place(true, 4, 0, .032)},
            {"jhud", place(false, 4, 0, -.06)},
            {"ghostSpeed", place(false, 7, .072, -.262, .9)},
            {"voice", place(true, 6, .012, -.03)},
            {"wr", place(false, 2, -.012, .04)},
            {"items", place(true, 7, -.08, -.222, .9)},
            {"tas", place(true, 5, -.012, -.16)}};
}

// Revision of the viewmodel defaults (viewmodel/defaults.ts VIEWMODEL_REV): 3 is v0.0.29's wider framing, with the
// gloves, cuffs and some sleeve in view (the website's CS:S preset keeps the old one); 4 halves the default Bob.
inline constexpr int viewmodel_revision = 4;
inline constexpr int viewmodel_framing_revision = 3;
// Bob amount, 1 = CS:S (viewmodel/defaults.ts VIEWMODEL_BOB): the full CS:S walk bob read as exaggerated. Revisions
// before 4 defaulted to CS:S.
inline constexpr double viewmodel_default_bob = .5;
inline constexpr double viewmodel_bob_before_revision_4 = 1;
// "Hide above" (JHUD and the strafe trainer) tops out here, as the website's HIDE_ABOVE_MAX.
inline constexpr double hide_above_max_units_per_second = 10000;

inline Json default_settings() {
    Json result = {
            {"sensitivity", 2.0},
            {"mYaw", 0.022},
            {"mPitch", 0.022},
            {"showPos", 0},
            {"verticalSensitivity", 2.0},
            {"separateVertical", false},
            {"cmdBinds", Json::object()},
            {"aliases", Json::object()},
            {"landing", {{"mode", "off"}, {"arc", false}, {"color", "#4de1ff"}}},
            // Turn rates follow cl_yawspeed and cl_anglespeedkey and freeze for each recording.
            {"invertY", false},
            {"holdRestart", false},
            {"holdRestartAfter", 5},
            {"mouseDiagnostics", false},
            {"inputBackend", "auto"},
            // Hidden: false goes back to the per-frame proration comparator (also --legacy-input). See timed_input.hpp.
            {"timedInput", true},
            {"crosshairStyle", "cross"},
            {"crosshairColor", "#4dff6a"},
            {"crosshairSize", 6.0},
            {"crosshairGap", 4.0},
            {"crosshairThickness", 2.0},
            {"crosshairAlpha", 1.0},
            {"crosshairOutline", true},
            {"viewmodelFov", 64.0},
            {"viewmodelX", .5},
            {"viewmodelY", 1.5},
            {"viewmodelZ", 0.0},
            {"viewmodelRev", viewmodel_revision},
            {"viewmodelLeftHand", false},
            {"viewmodelBob", viewmodel_default_bob},
            {"viewmodelSway", 1.0},
            // The inspect key starts the knife's tricks, or a quiet blade check first that only you see.
            {"viewmodelInspect", "tricks"},
            // In-eye camera options, off by default: a short dip after a really hard fall, a little more FOV when fast.
            {"viewmodelLandSettle", false},
            {"viewmodelSpeedFov", false},
            // cl_smoothstairs: the first-person view glides over steps you walk, as in CS:S. On by default.
            {"viewmodelSmoothStairs", true},
            {"showGhost", true},
            {"ghostOpacity", .55},
            {"ghostNearFade", true},
            {"ghostTag", true},
            {"othersAudio", true},
            {"ghostAudio", false},
            {"sfxVolume", .8},
            {"musicVolume", .5},
            {"uiVolume", .6},
            {"ambienceVolume", .7},
            {"mapVolume", .5},
            // Voice chat in rooms: on, at 80%, push to talk on X (the voiceRecord bind).
            {"voiceEnabled", true},
            {"voiceVolume", .8},
            {"muteSfx", false},
            {"muteUi", false},
            {"muteMusic", false},
            {"muteAmbience", false},
            {"muteMap", false},
            {"muteInBackground", true},
            {"audioMuteUnfocused", false},
            {"classicSounds", false},
            // Which game sounds play, "new" or "old" (sound_sets.hpp): menus and runs, and jumps and landings.
            {"audioSounds", "new"},
            {"audioMoves", "old"},
            // The menus' own sounds, and the sound at a stage or checkpoint.
            {"audioMenus", .4},
            {"audioMuteMenus", false},
            {"audioSplits", true},
            {"audioSpeedNotes", false},
            {"perfectTick", false},
            {"showHopFx", true},
            {"showPlayers", true},
            {"firstPersonRobe", true},
            {"audioKeySoundsEnabled", false},
            {"audioKeySoundsSet", "thock"},
            {"audioKeySoundsVolume", .6},
            {"audioKeySoundsKeys", "strafe"},
            {"audioPerfectSoundSet", "ping"},
            {"audioPerfectSoundVolume", .6},
            {"audioPerfectSoundStreak", true},
            {"audioPerfectSoundLength", "long"},
            {"announcer", default_announcer()},
            {"footsteps", true},
            {"weaponSounds", true},
            {"wind", false},
            {"colorBlind", "off"},
            {"gainTicks", true},
            {"speedColors", true},
            {"perfectIndicator", true},
            {"speedGraph", false},
            {"keysOverlay", true},
            {"keysStyle", "keycaps"},
            {"yawSpeed", 210.0},
            {"angleSpeedKey", 2.0},
            // Source look: CS:S's auto exposure and bloom on maps with HDR lighting.
            {"capturePbScreenshots", false},
            {"showPlayerGlow", true},
            {"firstPersonGlow", true},
            {"waterQuality", "simple"},
            {"zonesVisible", true},
            {"effectsVisible", true},
            {"triggersVisible", false},
            {"clipsVisible", false},
            {"fov", 90.0},
            {"sourceLook", true},
            {"vsync", false},
            {"fpsLimit", 1000},
            {"limitQueuedFrames", true},
            // Windows: present through DXGI ("on", "boost" adds NVIDIA's clock boost) with Reflex or Anti-Lag 2.
            {"lowLatencyMode", "off"},
            {"reflexFlash", false},
            {"volume", .8},
            {"muted", false},
            {"hudScale", 100.0},
            {"practiceKeepVelocity", true},
            // Kept checkpoints (web practice.keepCheckpoints, cl_cp_keep): come back on the next visit to the map.
            {"practiceKeepCheckpoints", true},
            // The save, load and noclip keys under the Practice line (web practice.showKeys).
            {"practiceShowKeys", true},
            // Your ping beside the FPS counter in rooms, join and leave lines, and how long a chat line stays.
            {"hudNetGraph", false},
            {"hudChatJoins", true},
            {"hudChatSecs", 12},
            {"hud", true},
            {"crosshair", true},
            {"viewmodel", true},
            {"jumpStats", false},
            // Jump stats: "sixth" (jump 6 only), "every" jump, or "interval" (every jumpStatsInterval jumps).
            {"jumpStatsMode", "sixth"},
            {"jumpStatsColors", true},
            {"jumpStatsInterval", 6},
            // JHUD (!jhud): what it shows and its colours. The element's switch is hudLayoutWeb's jhud.
            {"hudJhudSync", true},
            {"hudJhudJss", false},
            {"hudJhudAnalyzer", false},
            {"hudJhudSpeedColors", 6},
            {"hudJhudCutoff", 0},
            {"hudJhudHideAbove", 0},
            {"hudJhudColorsReallyBad", "#ff0000"},
            {"hudJhudColorsBad", "#ffa500"},
            {"hudJhudColorsMeh", "#00ff00"},
            {"hudJhudColorsGood", "#00ffff"},
            {"hudJhudColorsReallyGood", "#ffffff"},
            // The ghost the HUD's split and speed difference compare with.
            {"ghostCompare", "auto"},
            // Strafe trainer: smoothing is how many air ticks a reading averages (1 = every tick on its own).
            {"tasStrafer", "max"},
            {"tasGround", true},
            {"tasEdge", false},
            {"strafeTrainer", false},
            {"strafeTrainerSmoothing", 8},
            {"strafeTrainerHints", false},
            // HUD element positions, element id -> {x, y} in percent. Absent means the built-in place.
            {"hudLayout", Json::object()},
            {"hudLayoutWeb", default_hud_layout_web()},
            {"triggersStyle", "filled"},
            {"triggersThickness", 1.0},
            {"triggersOpacity", .16},
            {"triggersColorsTeleport", "#ff4040"},
            {"triggersColorsPush", "#3d8bff"},
            {"triggersColorsGravity", "#3ddc84"},
            {"triggersColorsOther", "#ffd23d"},
            {"triggersColorsClip", "#b35cff"},
            {"triggersColorsWall", "#b4bac4"},
            {"audioMusicMode", "always"},
            {"audioShuffle", true},
            {"audioPerfHud", true},
            {"hudHiddenKeeps", "speedKeys"},
            {"hudPlace", "off"},
            {"hudEdgeGlow", false},
            {"tagsPlayers", true},
            {"tagsThroughWalls", false},
            {"hudKeysOpacity", 1.0},
            {"hudKeysPressed", "#ffffff"},
            {"hudKeysIdle", "#9aa3b2"},
            {"hudKeysRowsWasd", true},
            {"hudKeysRowsActions", true},
            {"hudKeysRowsMouse", true},
            {"hudStrafeTrainerStyle", "classic"},
            {"hudStrafeTrainerFollow", false},
            {"hudStrafeTrainerZone", 10.0},
            {"hudStrafeTrainerHeight", 1.0},
            {"hudStrafeTrainerDimBelow", 0.0},
            {"hudStrafeTrainerHideAbove", 0},
            {"hudStrafeTrainerColor", "#ffffff"},
            {"hudStrafeTrainerShowPace", true},
            {"hudStrafeTrainerSound", false},
            {"hudSsjChat", false},
            {"hudSsjMinGain", 0},
            {"hudSsjFieldsSpeed", true},
            {"hudSsjFieldsDiff", true},
            {"hudSsjFieldsGain", true},
            {"hudSsjFieldsSync", true},
            {"hudSsjFieldsStrafes", true},
            {"hudSsjFieldsEff", false},
            {"hudSsjFieldsHeight", false},
            {"hudSsjFieldsTime", false},

            {"hudMovementFjtChat", false},
            {"hudMovementLj", false},
            {"hudMovementLjChat", true},
            {"nullBinds", false},
            {"wRelease", false},
            {"landfix", true},
            {"autoRestartWhen", "off"},
            {"autoRestartAction", "restart"},
            {"sfxPack", "default"},
            {"musicPack", "default"},
            // Discord: presence on by default; privacy mode hides everything.
            {"discordRichPresence", true},
            {"discordShowMap", true},
            {"discordJoin", true},
            {"discordJoinLobbies", false},
            {"privacyMode", false},
            {"binds",
             {{"forward", {"KeyW"}},
              {"back", {"KeyS"}},
              {"left", {"KeyA"}},
              {"right", {"KeyD"}},
              {"jump", {"Space", "MouseWheel"}},
              {"crouchJump", Json::array()},
              {"jumpToggle", Json::array()},
              {"duck", {"ControlLeft"}},
              {"use", {"KeyE"}},
              {"restart", {"KeyR"}},
              {"restartBonus", {"KeyB", "F4"}},
              {"restartMain", {"KeyM"}},
              {"cycleStyle", {"F3"}},
              {"attack", {"Mouse1"}},
              {"attack2", {"Mouse2"}},
              {"inspect", {"KeyF"}},
              {"viewmodel", {"KeyH"}},
              {"hideUi", {"F1"}},
              {"mute", {"KeyO"}},
              {"slot1", {"Digit1"}},
              {"slot2", {"Digit2"}},
              {"slot3", {"Digit3"}},
              {"lastWeapon", {"KeyQ"}},
              {"drop", {"KeyG"}},
              {"reload", Json::array()},
              {"giveUsp", {"Digit5"}},
              {"giveGlock", {"Digit6"}},
              {"practice", Json::array()},
              {"tasRewind", {"KeyV"}},
              {"tasPause", {"KeyK", "Mouse3"}},
              {"tasBack", {"Comma"}},
              {"tasStep", {"Period"}},
              {"tasSlower", {"BracketLeft"}},
              {"tasFaster", {"BracketRight"}},
              {"tasStrafer", {"KeyJ"}},
              {"cpSave", {"KeyC"}},
              {"cpTeleport", {"KeyX"}},
              // Shares X with the teleport: in a room with voice the key talks, elsewhere it teleports.
              {"voiceRecord", {"KeyX"}},
              {"cpPrev", Json::array()},
              {"cpNext", Json::array()},
              {"mainMenu", Json::array()},
              {"noclip", {"KeyZ"}},
              // Chat (say / say_team in CS:S), as the website binds it: Y and U.
              {"chat", {"KeyY", "KeyU"}},
              {"commandChat", Json::array()},
              {"console", {"Backquote"}},
              {"scoreboard", {"Tab"}},
              {"spectatorNext", Json::array()},
              {"spectatorPrevious", Json::array()},
              {"spectatorMode", {"KeyN"}},
              // A toggle most players never use shouldn't take a key off anyone: !freecam always works.
              {"freecam", Json::array()},
              {"setStart", {"Digit4"}},
              {"clearStart", Json::array()},
              {"nextWeapon", Json::array()},
              {"prevWeapon", Json::array()},
              {"gunMenu", {"Digit7"}},
              {"nextTrack", {"KeyP"}},
              {"keysOverlay", Json::array()},
              {"hudEditor", {"F2"}},
              {"thirdPerson", {"KeyT"}},
              {"flashlight", {"KeyL"}},
              {"showTriggers", {"Mouse3"}},
              {"showClips", Json::array()},
              {"turnLeft", {"ArrowLeft"}},
              {"turnRight", {"ArrowRight"}},
              {"turnFast", {"ArrowUp"}}}}
    };
    for (const auto &style : styles)
        result[style_sensitivity_key(style)] = 0;
    result.update(default_window_settings());
#if __has_include("graphics_settings.hpp")
    result.update(default_graphics_settings());
    result["binds"].update(default_graphics_binds());
#endif
    return result;
}

// How long a chat line stays up, in whole seconds (web ui/settings.ts CHAT_SECS).
inline constexpr double chat_line_min_seconds = 3;
inline constexpr double chat_line_max_seconds = 60;

// Setting keys understood by the C++ HUD. Published with host state for menu capability gating.
inline Json hud_capabilities() {
    return Json::array(
            {"movementStats",
             "longjump",
             "triggerMenu",
             "hudLayout",
             "hudLayoutWeb",
             "audioPerfHud",
             "hudScale",
             "hudHiddenKeeps",
             "hudPlace",
             "hudEdgeGlow",
             "keysOverlay",
             "keysStyle",
             "hudKeysOpacity",
             "hudKeysPressed",
             "hudKeysIdle",
             "hudKeysRowsWasd",
             "hudKeysRowsActions",
             "hudKeysRowsMouse",
             "tagsPlayers",
             "tagsThroughWalls",
             "jumpStats",
             "hudSsjChat",
             "hudSsjMinGain",
             "jumpStatsMode",
             "jumpStatsInterval",
             "jumpStatsColors",
             "hudSsjFieldsSpeed",
             "hudSsjFieldsDiff",
             "hudSsjFieldsGain",
             "hudSsjFieldsSync",
             "hudSsjFieldsStrafes",
             "hudSsjFieldsEff",
             "hudSsjFieldsHeight",
             "hudSsjFieldsTime",
             "hudJhudSync",
             "hudJhudJss",
             "hudJhudAnalyzer",
             "hudJhudSpeedColors",
             "hudJhudCutoff",
             "hudJhudHideAbove",
             "hudJhudColorsReallyBad",
             "hudJhudColorsBad",
             "hudJhudColorsMeh",
             "hudJhudColorsGood",
             "hudJhudColorsReallyGood",
             "ghostCompare",

             "tasStrafer",
             "tasGround",
             "tasEdge",
             "strafeTrainer",
             "hudStrafeTrainerStyle",
             "hudStrafeTrainerFollow",
             "strafeTrainerSmoothing",
             "strafeTrainerHints",
             "hudStrafeTrainerZone",
             "hudStrafeTrainerHeight",
             "hudStrafeTrainerDimBelow",
             "hudStrafeTrainerHideAbove",
             "hudStrafeTrainerColor",
             "hudStrafeTrainerShowPace",
             "hudStrafeTrainerSound",
             "hudMovementFjtChat",
             "hudMovementLj",
             "hudMovementLjChat",
             "nullBinds",
             "wRelease",
             "landfix",
             "autoRestartWhen",
             "autoRestartAction",
             "holdRestartAfter",
             "practiceKeepCheckpoints",
             "showHopFx",
             "showPlayers",
             "firstPersonRobe",
             "audioKeySoundsEnabled",
             "audioKeySoundsSet",
             "audioKeySoundsVolume",
             "audioKeySoundsKeys",
             "audioPerfectSoundSet",
             "audioPerfectSoundVolume",
             "audioPerfectSoundStreak",
             "audioPerfectSoundLength",
             "audioSounds",
             "audioMoves",
             "audioMenus",
             "audioMuteMenus",
             "audioSplits",
             "audioMuteUnfocused",
             "practiceShowKeys",
             "hudNetGraph",
             "hudChatJoins",
             "hudChatSecs",
             "audioSpeedNotes"}
    );
}

// The HUD elements a layout may place. hud.hpp draws them; ui/hud-layout.ts lists them.
inline const std::set<std::string> hud_elements = {
        "crosshair", "map",       "fps",           "timer",     "speed",      "runStats",
        "status",    "jumpStats", "strafeTrainer", "splits",    "speedGraph", "keys",
        "health",    "notice",    "replay",        "split",     "track",      "stage",
        "stats",     "sync",      "ghostKeys",     "graph",     "pb",         "chat",
        "ammo",      "startPre",  "strafeOffsets", "firstJump", "longJump",   "spectators",
        "practice",  "jhud",      "ghostSpeed",    "voice",     "wr",         "items",
        "tas"
};

inline bool valid_bind_code(const std::string &code) {
    if (code.size() == 4 && code.starts_with("Key")) return code[3] >= 'A' && code[3] <= 'Z';
    if (code.size() == 6 && code.starts_with("Digit")) return code[5] >= '0' && code[5] <= '9';
    if (code.size() == 7 && code.starts_with("Numpad")) return code[6] >= '0' && code[6] <= '9';
    if (code.size() == 6 && code.starts_with("Mouse")) return code[5] >= '1' && code[5] <= '5';
    if (code.size() >= 2 && code.size() <= 3 && code[0] == 'F') {
        try {
            size_t n = 0;
            int f = std::stoi(code.substr(1), &n);
            return n == code.size() - 1 && f >= 1 && f <= 12 && f != 10;
        } catch (...) {
            return false;
        }
    }
    static const std::set<std::string> other = {
            "Space",      "ControlLeft", "ControlRight", "ShiftLeft",   "ShiftRight",   "AltLeft",  "AltRight",
            "Tab",        "Enter",       "Backspace",    "ArrowLeft",   "ArrowRight",   "ArrowUp",  "ArrowDown",
            "MouseWheel", "MWheelUp",    "MWheelDown",   "BracketLeft", "BracketRight", "Minus",    "Equal",
            "Comma",      "Period",      "Slash",        "Semicolon",   "Quote",        "Backquote",
            "NumpadEnter", "NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal"
    };
    return other.contains(code);
}

// A website layout change that moves an element (a preset, a layout code) replaces a v0.5.1 placement of that
// element. Showing or hiding one moves nothing, so placements made in v0.5.1 stay.
inline void drop_moved_legacy_places(Json &legacy, const Json &before, const Json &after) {
    for (const auto &[id, place] : after.items()) {
        const auto old = before.find(id);
        bool moved = old == before.end();
        for (const char *field : {"a", "x", "y", "s"})
            moved = moved || !old->contains(field) || old->at(field) != place.value(field, Json());
        if (!moved) continue;
        for (auto entry = legacy.begin(); entry != legacy.end();) {
            if (canonical_hud_id(entry.key()) == canonical_hud_id(id))
                entry = legacy.erase(entry);
            else
                ++entry;
        }
    }
}

inline bool strafe_trainer_enabled(const Json &settings) {
    const auto &layout = settings.at("hudLayoutWeb");
    const auto trainer = layout.find("strafeTrainer");
    return trainer == layout.end() ? settings.at("strafeTrainer").get<bool>() : trainer->at("on").get<bool>();
}

// Well above the number of settings, so a full set always fits in one patch.
constexpr size_t settings_max_keys = 1024;

// A patch is atomic. Invalid persisted input never silently changes half the controls.
inline Json patch_settings(const Json &current, const Json &patch, bool switch_layout = true) {
    if (!patch.is_object() || patch.size() > settings_max_keys) throw std::runtime_error("Invalid settings object");
    Json out = current;
    const auto defaults = default_settings();
    for (auto it = patch.begin(); it != patch.end(); ++it) {
        const auto &key = it.key();
        const auto &v = it.value();
#if __has_include("graphics_settings.hpp")
        if (patch_graphics_setting(out, key, v)) continue;
#endif
        if (!defaults.contains(key)) throw std::runtime_error("Unknown setting: " + key);
        if (key == "announcer") {
            out[key] = patch_announcer(out.at(key), v);
            continue;
        } else if (key == "tasStrafer") {
            if (v != "max" && v != "keys" && v != "off") throw std::runtime_error("Invalid TAS strafer");
        } else if (key == "windowMode") {
            if (!v.is_string() || !valid_window_mode(v.get<std::string>()))
                throw std::runtime_error("Invalid window mode");
        } else if (key == "fullscreenMode") {
            const auto mode = read_fullscreen_mode(v);
            if (!mode) throw std::runtime_error("Invalid fullscreen mode");
            out[key] = fullscreen_mode_json(*mode);
            continue;
        } else if (key == "fullscreenScaling") {
            if (!v.is_string() || !valid_fullscreen_scaling(v.get<std::string>()))
                throw std::runtime_error("Invalid fullscreen scaling");
        } else if (defaults[key].is_boolean()) {
            if (!v.is_boolean()) throw std::runtime_error("Setting must be true or false: " + key);
        } else if (key == "binds") {
            if (!v.is_object() || v.size() > defaults["binds"].size()) throw std::runtime_error("Invalid key bindings");
            auto binds = out["binds"];
            for (auto b = v.begin(); b != v.end(); ++b) {
                if (!defaults["binds"].contains(b.key()) || !b.value().is_array() || b.value().size() > 4)
                    throw std::runtime_error("Invalid action binding");
                for (const auto &code : b.value())
                    if (!code.is_string() || !valid_bind_code(code.get<std::string>()))
                        throw std::runtime_error("Unsupported key or mouse button");
                binds[b.key()] = b.value();
            }
            out["binds"] = std::move(binds);
            continue;
        } else if (key == "cmdBinds") {
            if (!v.is_object() || v.size() > 512) throw std::runtime_error("Invalid command binds");
            Json commands = Json::object();
            for (const auto &[code, text] : v.items()) {
                if (!valid_bind_code(code) || !text.is_string() || text.get_ref<const std::string &>().size() > 2048)
                    throw std::runtime_error("Invalid command bind");
                commands[code] = text;
            }
            out[key] = std::move(commands);
            continue;
        } else if (key == "aliases") {
            if (!v.is_object() || v.size() > 128) throw std::runtime_error("Invalid aliases");
            Json aliases = Json::object();
            for (const auto &[name, text] : v.items()) {
                if (name.empty() || name.size() > 32
                    || !std::all_of(
                            name.begin(),
                            name.end(),
                            [](unsigned char c) { return std::isalnum(c) || c == '_' || c == '+' || c == '-'; }
                    )
                    || !text.is_string() || text.get_ref<const std::string &>().size() > 2048)
                    throw std::runtime_error("Invalid alias");
                aliases[name] = text;
            }
            out[key] = std::move(aliases);
            continue;
        } else if (key == "landing") {
            if (!v.is_object() || v.size() != 3 || !v.contains("mode") || !v.contains("arc") || !v.contains("color")
                || !v["mode"].is_string() || !v["arc"].is_boolean() || !v["color"].is_string())
                throw std::runtime_error("Invalid landing settings");
            const auto mode = v["mode"].get<std::string>();
            const auto color = v["color"].get<std::string>();
            if ((mode != "off" && mode != "practice" && mode != "always") || color.size() != 7 || color[0] != '#'
                || !std::all_of(color.begin() + 1, color.end(), [](unsigned char c) { return std::isxdigit(c); }))
                throw std::runtime_error("Invalid landing settings");
            out[key] = v;
            continue;
        } else if (key == "hudLayout" || key == "hudLayoutWeb") {
            const bool web_schema = key == "hudLayoutWeb";
            // Replaces the whole layout: what isn't listed goes back to its built-in place.
            if (!v.is_object() || v.size() > hud_elements.size()) throw std::runtime_error("Invalid HUD layout");
            for (const auto &[id, place] : v.items()) {
                if (!hud_elements.contains(id) || !place.is_object() || place.empty()
                    || (web_schema && !defaults.at("hudLayoutWeb").contains(id)))
                    throw std::runtime_error("Invalid HUD layout entry");
                const bool anchored = web_schema || place.contains("a");
                if (web_schema
                    && (!place.contains("on") || !place.contains("a") || !place.contains("x") || !place.contains("y")
                        || !place.contains("s") || place.size() != 5))
                    throw std::runtime_error("Web HUD entries need on, a, x, y and s");
                const std::set<std::string> fields = anchored ? std::set<std::string>{"a", "x", "y", "s", "on"}
                                                              : std::set<std::string>{"x", "y", "scale", "visible"};
                for (const auto &[field, value] : place.items()) {
                    if (!fields.contains(field)) throw std::runtime_error("Unknown HUD layout field");
                    if (field == "on" || field == "visible") {
                        if (!value.is_boolean()) throw std::runtime_error("HUD visibility must be boolean");
                        continue;
                    }
                    if (!value.is_number() || !std::isfinite(value.get<double>()))
                        throw std::runtime_error("HUD layout must be finite");
                    const double number = value.get<double>();
                    if (field == "a" && (number != std::floor(number) || number < 0 || number > 8))
                        throw std::runtime_error("HUD anchor must be 0–8");
                    if ((field == "s" || field == "scale") && (number < .4 || number > 3))
                        throw std::runtime_error("HUD element scale must be .4–3");
                    if ((field == "x" || field == "y")
                        && (number < (anchored ? -2 : 0) || number > (anchored ? 2 : 100)))
                        throw std::runtime_error("HUD position is out of range");
                }
                if (place.contains("x") != place.contains("y") || (anchored && !place.contains("x"))
                    || (!place.contains("x") && !place.contains("visible") && !place.contains("scale")))
                    throw std::runtime_error("HUD position needs both axes");
            }
            if (web_schema && switch_layout && !patch.contains("hudLayout"))
                drop_moved_legacy_places(out["hudLayout"], current.at("hudLayoutWeb"), v);
        } else if (key == "viewmodelInspect") {
            if (!v.is_string() || (v != "tricks" && v != "quiet"))
                throw std::runtime_error("Inspect style must be tricks or quiet");
        } else if (key == "audioKeySoundsSet" || key == "audioKeySoundsKeys" || key == "audioPerfectSoundSet"
                   || key == "audioPerfectSoundLength" || key == "audioSounds" || key == "audioMoves") {
            const auto choices = key == "audioKeySoundsSet"    ? std::set<std::string>{"thock", "click", "wood", "blip"}
                                 : key == "audioSounds" || key == "audioMoves" ? std::set<std::string>{"new", "old"}
                                 : key == "audioKeySoundsKeys" ? std::set<std::string>{"strafe", "movement"}
                                 : key == "audioPerfectSoundSet"
                                         ? std::set<std::string>{"ping", "marimba", "chime", "pop"}
                                         : std::set<std::string>{"short", "long"};
            if (!v.is_string() || !choices.contains(v.get<std::string>()))
                throw std::runtime_error("Unknown setting choice: " + key);
        } else if (key == "triggersStyle" || key == "audioMusicMode") {
            const auto choices = key == "triggersStyle" ? std::set<std::string>{"filled", "outline", "bottom"}
                                                        : std::set<std::string>{"always", "menus", "off"};
            if (!v.is_string() || !choices.contains(v.get<std::string>()))
                throw std::runtime_error("Unknown setting choice: " + key);
        } else if (key == "hudHiddenKeeps" || key == "hudPlace" || key == "hudStrafeTrainerStyle"
                   || key == "autoRestartWhen" || key == "autoRestartAction" || key == "ghostCompare") {
            const auto choices =
                    key == "hudHiddenKeeps" ? std::set<std::string>{"speedKeys", "nothing"}
                    : key == "ghostCompare" ? std::set<std::string>{"auto", "pb", "wr", "custom"}
                    : key == "hudPlace"     ? std::set<std::string>{"off", "place", "top"}
                    : key == "hudStrafeTrainerStyle"
                            ? std::set<std::string>{"classic", "detailed", "minimal", "bar", "gauge", "arc"}
                    : key == "autoRestartWhen" ? std::set<std::string>{"off", "pb", "wr", "ghost"}
                                               : std::set<std::string>{"restart", "sound"};
            if (!v.is_string() || !choices.contains(v.get<std::string>()))
                throw std::runtime_error("Unknown setting choice: " + key);
        } else if (key == "hudKeysPressed" || key == "hudKeysIdle" || key == "hudStrafeTrainerColor"
                   || key.starts_with("triggersColors") || key.starts_with("hudJhudColors")) {
            if (!v.is_string()) throw std::runtime_error("Color must be #rrggbb");
            const auto color = v.get<std::string>();
            if (color.size() != 7 || color[0] != '#'
                || !std::all_of(color.begin() + 1, color.end(), [](unsigned char c) { return std::isxdigit(c); }))
                throw std::runtime_error("Color must be #rrggbb");
        } else if (key == "jumpStatsMode") {
            if (!v.is_string()) throw std::runtime_error("Setting must be text: " + key);
            const auto mode = v.get<std::string>();
            if (mode != "sixth" && mode != "every" && mode != "interval")
                throw std::runtime_error("Jump stats mode must be sixth, every or interval");
        } else if (key == "crosshairStyle" || key == "keysStyle" || key == "crosshairColor") {
            if (!v.is_string()) throw std::runtime_error("Setting must be text: " + key);
            const auto choice = v.get<std::string>();
            if (key == "crosshairStyle"
                && !std::set<std::string>{"cross", "cross-dot", "dot", "t", "circle", "none"}.contains(choice))
                throw std::runtime_error("Unknown crosshair style");
            if (key == "keysStyle" && !std::set<std::string>{"classic", "minimal", "keycaps"}.contains(choice))
                throw std::runtime_error("Unknown keys style");
            if (key == "crosshairColor"
                && (choice.size() != 7 || choice[0] != '#'
                    || !std::all_of(choice.begin() + 1, choice.end(), [](unsigned char c) {
                           return std::isxdigit(c);
                       })))
                throw std::runtime_error("Crosshair color must be #rrggbb");
        } else if (key == "colorBlind") {
            if (!v.is_string() || (v != "off" && v != "redGreen" && v != "blueYellow"))
                throw std::runtime_error("Unknown color-blind palette");
        } else if (key == "lowLatencyMode") {
            if (!v.is_string() || (v != "off" && v != "on" && v != "boost"))
                throw std::runtime_error("Low latency mode must be off, on or boost");
        } else if (key == "inputBackend") {
            if (!v.is_string() || (v != "auto" && v != "sdl" && v != "raw"))
                throw std::runtime_error("Invalid input backend");
        } else if (key == "waterQuality") {
            if (!v.is_string() || (v != "simple" && v != "refracted"))
                throw std::runtime_error("Water quality must be simple or refracted");
        } else if (defaults[key].is_string()) {
            // Audio pack choices. Only these two words are ever stored, so the
            // value can never become a path the client would then go looking
            // for: which folder "custom" means is decided by the client alone.
            if (!v.is_string()) throw std::runtime_error("Setting must be text: " + key);
            const auto choice = v.get<std::string>();
            if (choice != "default" && choice != "custom")
                throw std::runtime_error("Audio pack must be default or custom: " + key);
        } else {
            if (!v.is_number() || !std::isfinite(v.get<double>()))
                throw std::runtime_error("Setting must be finite: " + key);
            const auto n = v.get<double>();
            if (key.starts_with("styleSens") && (n < 0 || n > 100))
                throw std::runtime_error("A style's sensitivity must be 0-100");
            if ((key == "sensitivity" || key == "verticalSensitivity") && (n < .01 || n > 100))
                throw std::runtime_error("Sensitivity must be .01–100");
            if ((key == "mYaw" || key == "mPitch") && (n < .001 || n > 1))
                throw std::runtime_error("Mouse yaw or pitch must be .001–1");
            if (key == "showPos" && (n != std::floor(n) || n < 0 || n > 2))
                throw std::runtime_error("cl_showpos must be 0, 1 or 2");
            if (key == "hudScale" && (n != std::floor(n) || n < 50 || n > 175))
                throw std::runtime_error("HUD scale must be 50–175%");
            if (key == "fov" && (n < 60 || n > 130)) throw std::runtime_error("FOV must be 60–130");
            if (key == "viewmodelFov" && (n < 30 || n > 100)) throw std::runtime_error("Viewmodel FOV must be 30–100");
            if ((key == "viewmodelX" || key == "viewmodelY" || key == "viewmodelZ") && (n < -10 || n > 10))
                throw std::runtime_error("Viewmodel offsets must be -10–10");
            if ((key == "viewmodelBob" || key == "viewmodelSway") && (n < 0 || n > 2))
                throw std::runtime_error("Bob must be 0–2");
            if ((key == "crosshairSize" || key == "crosshairGap") && (n < 0 || n > 40))
                throw std::runtime_error("Crosshair dimensions must be 0–40");
            if (key == "crosshairThickness" && (n < .5 || n > 10))
                throw std::runtime_error("Crosshair thickness must be .5–10");
            if ((key == "volume" || key == "sfxVolume" || key == "musicVolume" || key == "uiVolume" || key == "audioMenus"
                 || key == "ambienceVolume" || key == "mapVolume" || key == "voiceVolume" || key == "crosshairAlpha"
                 || key == "ghostOpacity" || key == "audioKeySoundsVolume" || key == "audioPerfectSoundVolume")
                && (n < 0 || n > 1))
                throw std::runtime_error("Volume must be 0–1");
            if (key == "yawSpeed" && (n < 60 || n > 720)) throw std::runtime_error("Yaw speed must be 60–720");
            if (key == "angleSpeedKey" && (n < 1 || n > 4)) throw std::runtime_error("Turn multiplier must be 1–4");
            if (key == "triggersThickness" && (n < 1 || n > 6))
                throw std::runtime_error("Trigger thickness must be 1–6");
            if (key == "triggersOpacity" && (n < 0 || n > 1)) throw std::runtime_error("Trigger opacity must be 0–1");
            if (key == "hudKeysOpacity" && (n < .2 || n > 1)) throw std::runtime_error("Keys opacity must be .2–1");
            if (key == "hudStrafeTrainerZone" && (n != std::floor(n) || n < 2 || n > 30))
                throw std::runtime_error("Trainer zone must be a whole number 2–30");
            if (key == "hudStrafeTrainerHeight" && (n < .5 || n > 3))
                throw std::runtime_error("Trainer height must be .5–3");
            if (key == "hudStrafeTrainerDimBelow" && (n != std::floor(n) || n < 0 || n > 90))
                throw std::runtime_error("Trainer dim threshold must be a whole number 0–90");
            if (key == "strafeTrainerSmoothing" && (n != std::floor(n) || n < 1 || n > 50))
                throw std::runtime_error("Strafe trainer smoothing must be a whole number 1–50");
            if (key == "jumpStatsInterval" && (n != std::floor(n) || n < 2 || n > 50))
                throw std::runtime_error("Jump stats interval must be a whole number 2–50");
            if (key == "hudSsjMinGain" && (n != std::floor(n) || n < 0 || n > 100))
                throw std::runtime_error("Jump stats gain filter must be a whole number 0–100");
            if (key == "hudJhudSpeedColors" && (n != std::floor(n) || n < 1 || n > 16))
                throw std::runtime_error("JHUD speed colours must be a whole number 1–16");
            if (key == "hudJhudCutoff" && (n != std::floor(n) || n < 0 || n > 30))
                throw std::runtime_error("JHUD cutoff must be a whole number 0–30");
            if ((key == "hudJhudHideAbove" || key == "hudStrafeTrainerHideAbove")
                && (n != std::floor(n) || n < 0 || n > hide_above_max_units_per_second))
                throw std::runtime_error("Hide above must be a whole number 0–10000");
            if (key == "holdRestartAfter" && (n != std::floor(n) || n < 0 || n > 60))
                throw std::runtime_error("Hold after must be a whole number of minutes 0–60");
            if (key == "hudChatSecs" && (n != std::floor(n) || n < chat_line_min_seconds || n > chat_line_max_seconds))
                throw std::runtime_error("Chat lines stay 3-60 whole seconds");
            if (key == "fpsLimit" && (n != std::floor(n) || (n != 0 && (n < 30 || n > 1000))))
                throw std::runtime_error("FPS limit must be 0 or 30–1000");
        }
        out[key] = v;
    }
    // The menu's layout switch is authoritative; retain the old native key for saved settings and host messages.
    if (patch.contains("hudLayoutWeb") && patch.at("hudLayoutWeb").contains("strafeTrainer")) {
        out["strafeTrainer"] = out.at("hudLayoutWeb").at("strafeTrainer").at("on");
    } else if (patch.contains("strafeTrainer")) {
        out["hudLayoutWeb"]["strafeTrainer"]["on"] = out.at("strafeTrainer");
    }
    return out;
}

// A layout saved before an element existed takes that element's default place and switch. Absent would mean "shown".
// The items count goes beside the timer.
inline void fill_new_hud_elements(Json &settings) {
    const auto defaults = default_hud_layout_web();
    auto &layout = settings["hudLayoutWeb"];
    if (!layout.contains("items")) layout["items"] = items_place(layout.value("timer", Json()), defaults);
    for (const auto &[id, place] : defaults.items()) {
        if (!layout.contains(id)) layout[id] = place;
    }
}

// A framing saved before revision 3 that still equals that revision's default (54 / .6 / 1.5 / -.9; an absent value
// counts as equal) moves to the current one. Any change of theirs keeps all four.
inline void migrate_viewmodel_framing(Json &saved) {
    const std::pair<const char *, double> previous[] = {
            {"viewmodelFov", 54}, {"viewmodelX", .6}, {"viewmodelY", 1.5}, {"viewmodelZ", -.9}
    };
    const bool unchanged = std::all_of(std::begin(previous), std::end(previous), [&](const auto &field) {
        return !saved.contains(field.first)
               || (saved[field.first].is_number() && saved[field.first].template get<double>() == field.second);
    });
    if (unchanged)
        for (const auto &field : previous)
            saved.erase(field.first);
}

// The website's viewmodel migration (ui/settings.ts migrateViewmodel). The whole settings file is saved on any change,
// defaults included, so a value still equal to the default it was saved under is one the player never changed: it
// moves to the current default once. Revisions before 3 check the framing, revisions before 4 the Bob (exactly CS:S's
// 1 becomes half). Either way the file is marked current, so choosing an old value again later (the CS:S framing
// preset, Bob 100%) sticks.
inline void migrate_viewmodel(Json &saved) {
    if (!saved.is_object()) return;
    const auto revision = saved.find("viewmodelRev");
    const double saved_revision = revision != saved.end() && revision->is_number() ? revision->get<double>() : 1;
    if (saved_revision >= viewmodel_revision) return;
    if (saved_revision < viewmodel_framing_revision) migrate_viewmodel_framing(saved);
    const auto bob = saved.find("viewmodelBob");
    if (bob != saved.end() && bob->is_number() && bob->get<double>() == viewmodel_bob_before_revision_4)
        *bob = viewmodel_default_bob;
    saved["viewmodelRev"] = viewmodel_revision;
}

// New installs start with VSync off and a 1000 FPS cap (lowest input latency; see display_defaults.hpp). A settings
// file from before that keeps what it had: VSync on and no cap were the defaults then.
inline void keep_saved_display(Json &saved) {
    if (!saved.is_object()) {
        return;
    }
    if (!saved.contains("vsync")) {
        saved["vsync"] = true;
    }
    if (!saved.contains("fpsLimit")) {
        saved["fpsLimit"] = 0;
    }
}

inline void backup_settings(const std::filesystem::path &file) {
    auto previous = file;
    previous += ".previous";
    std::filesystem::copy_file(file, previous, std::filesystem::copy_options::overwrite_existing);
}

// Actions added after a player saved their binds get their default keys, minus any key the saved binds already use
// (the website's migrateBinds), so a key the player gave to something else keeps it. Push to talk shares its key by
// design (a voice room gives X to voice), so it keeps X.
inline void fill_new_binds(const Json &saved, Json &out) {
    const auto binds = saved.find("binds");
    if (binds == saved.end() || !binds->is_object()) return;
    std::set<std::string> used;
    for (const auto &[action, codes] : binds->items())
        if (codes.is_array())
            for (const auto &code : codes)
                if (code.is_string()) used.insert(code.get<std::string>());
    for (auto &[action, codes] : out["binds"].items()) {
        if (binds->contains(action) || action == "voiceRecord") continue;
        if (action == "tasPause" && binds->value("showTriggers", Json::array()) == Json::array({"Mouse3"})) {
            if (used.contains("KeyK")) codes = Json::array({"Mouse3"});
            continue;
        }
        Json free = Json::array();
        for (const auto &code : codes)
            if (!used.contains(code.get<std::string>())) free.push_back(code);
        codes = std::move(free);
    }
}

// v0.9.11 split "mute in background": it now means while the window can't be seen, and another window in front has a
// switch of its own. A setup from before keeps going quiet on alt-tab. The practice keys start on for new players only.
inline void migrate_new_switches(Json &saved) {
    if (!saved.contains("audioMuteUnfocused")) {
        const auto muted = saved.find("muteInBackground");
        saved["audioMuteUnfocused"] = muted == saved.end() || !muted->is_boolean() || muted->get<bool>();
    }
    if (!saved.contains("practiceShowKeys")) saved["practiceShowKeys"] = false;
}

// v0.9.12 gave the menus their own volume; they played at Interface before. A player who set that, muted it or picked the
// Old sounds keeps their menus as loud as they were; everyone else gets the new, lower default (web migrateAudio).
inline void migrate_menu_volume(Json &saved) {
    if (saved.contains("audioMenus")) return;
    constexpr double interface_default = .6;
    const auto level = saved.find("uiVolume");
    const bool old_sounds = saved.value("audioSounds", Json()) == "old";
    if (level != saved.end() && level->is_number() && (level->get<double>() != interface_default || old_sounds))
        saved["audioMenus"] = *level;
    if (saved.value("muteUi", Json()) == true) saved["audioMuteMenus"] = true;
}

inline Json load_settings(const std::filesystem::path &file) {
    auto out = default_settings();
    if (!std::filesystem::exists(file)) return out;
    Json saved;
    try {
        constexpr size_t settings_max_bytes = 64 * 1024;
        std::ifstream stream(file, std::ios::binary);
        std::string bytes(settings_max_bytes + 1, '\0');
        stream.read(bytes.data(), bytes.size());
        if (stream.bad() || (!stream.eof() && stream.fail())) throw std::runtime_error("Could not read settings");
        bytes.resize(static_cast<size_t>(stream.gcount()));
        if (bytes.size() > settings_max_bytes) throw std::runtime_error("Settings file is too large");
        saved = Json::parse(bytes);
        if (!saved.is_object()) throw std::runtime_error("Invalid settings object");
    } catch (...) {
        backup_settings(file);
        throw;
    }
    if (!saved.contains("clipsVisible") && saved.value("triggersVisible", Json(false)) == true)
        saved["clipsVisible"] = true;
    if (saved.contains("yawSpeedAlt") && saved["yawSpeedAlt"].is_number()) {
        const auto speed = saved.value("yawSpeed", Json(210.0));
        const double alternate = saved["yawSpeedAlt"].get<double>();
        if (speed.is_number() && std::isfinite(speed.get<double>()) && speed.get<double>() > 0) {
            if (!saved.contains("angleSpeedKey") && std::isfinite(alternate))
                saved["angleSpeedKey"] = std::clamp(alternate / speed.get<double>(), 1.0, 4.0);
            saved["yawSpeed"] = std::clamp(speed.get<double>(), 60.0, 720.0);
        }
        saved.erase("yawSpeedAlt");
    }
#if __has_include("graphics_settings.hpp")
    migrate_retired_models(saved);
    migrate_precipitation(saved);
#endif
    keep_saved_display(saved);
    migrate_viewmodel(saved);
    migrate_new_switches(saved);
    migrate_menu_volume(saved);
    bool backed_up = false;
    for (auto entry = saved.begin(); entry != saved.end(); ++entry) {
        if (entry.key() == "binds" && entry->is_object()) {
            for (auto bind = entry->begin(); bind != entry->end(); ++bind) {
                try {
                    out = patch_settings(out, {{"binds", {{bind.key(), bind.value()}}}});
                } catch (const std::exception &error) {
                    if (!backed_up) backup_settings(file);
                    backed_up = true;
                    std::cerr << "Ignoring binding " << bind.key() << ": " << error.what() << '\n';
                }
            }
            continue;
        }
        try {
            out = patch_settings(out, {{entry.key(), entry.value()}}, false);
        } catch (const std::exception &error) {
            if (!backed_up) backup_settings(file);
            backed_up = true;
            std::cerr << "Ignoring setting " << entry.key() << ": " << error.what() << '\n';
        }
    }
    fill_new_binds(saved, out);
    fill_new_hud_elements(out);
    return out;
}

inline void save_settings(const std::filesystem::path &file, const Json &settings) {
    atomic_write_file(file, settings.dump(2) + '\n');
}
}  // namespace native
