#include "hud_theme.hpp"
#include "movement_hud.hpp"
#include "hud_trainer.hpp"
#include "crosshair_shape.hpp"
#include "hud_editor_layout.hpp"
#include "hud_layout.hpp"
#include "hud_result.hpp"
#include "run_length.hpp"
#include "toasts.hpp"
#include "room_modes.hpp"
#include "room_state.hpp"
#include "weapon_menu.hpp"
#include "native_chat.hpp"
#include "capabilities.hpp"
#include <memory>
#include <cassert>
#include <set>
#include <iostream>
#include <filesystem>
#include <fstream>
#include <vector>

#include <cstdlib>
#include <new>
static bool count_allocations = false;
static size_t allocation_count = 0;

void *operator new(std::size_t bytes) {
    if (count_allocations) ++allocation_count;
    if (void *memory = std::malloc(bytes ? bytes : 1)) return memory;
    throw std::bad_alloc();
}

void operator delete(void *memory) noexcept {
    std::free(memory);
}

void operator delete(void *memory, std::size_t) noexcept {
    std::free(memory);
}

namespace {
struct NoAllocations {
    NoAllocations() {
        allocation_count = 0;
        count_allocations = true;
    }

    ~NoAllocations() {
        count_allocations = false;
        assert(allocation_count == 0);
    }
};

struct DrawProbe {
    // On the heap: several probes share one test function, and Windows gives the main thread a 1 MB stack.
    std::vector<native::HudLabel<512>> labels = std::vector<native::HudLabel<512>>(256);
    size_t texts = 0;
    size_t rects = 0;
    size_t flags = 0;
    size_t names = 0;
    size_t avatars = 0;
    bool particle_after_text = false;

    bool has(std::string_view value) const {
        for (size_t i = 0; i < texts; ++i) {
            if (labels[i].view().find(value) != std::string_view::npos) return true;
        }
        return false;
    }

    void overlay_begin(int, int, float) {}

    void overlay_end(int, int) {}

    void overlay_text(float x, float y, std::string_view text, float, native::NameColor, bool = false) {
        assert(std::isfinite(x) && std::isfinite(y));
        if (texts < labels.size()) labels[texts++].assign(text);
    }

    void overlay_fade(float) {}

    void overlay_quad(const std::array<native::HudPoint, 4> &, const std::array<native::NameColor, 4> &) {}

    float overlay_pixel() const { return 1; }

    void overlay_rect(float x, float y, float width, float height, native::NameColor) {
        assert(std::isfinite(x) && std::isfinite(y) && width >= 0 && height >= 0);
        particle_after_text |= texts > 0 && width == 3 && height == 5;
        ++rects;
    }

    void overlay_flag(float, float, std::string_view) { ++flags; }

    void overlay_mark(float, float, native::NameMark, native::NameColor) {}

    void overlay_avatar(float, float, unsigned, native::NameColor) { ++avatars; }

    float overlay_text_width(std::string_view text, float size) const { return float(text.size()) * size * .6f; }

    float overlay_name_width(std::string_view text, float size, const native::NameAppearance &) const {
        return overlay_text_width(text, size);
    }

    void overlay_name(float, float, std::string_view, float, const native::NameAppearance &, double, bool = false) {
        ++names;
    }
};

bool rejects_setting(const native::Json &settings, const std::string &key, const native::Json &value) {
    try {
        native::patch_settings(settings, {{key, value}});
    } catch (const std::exception &) {
        return true;
    }
    return false;
}

void test_web_settings_schema() {
    const auto cases = native::Json::parse(R"schema([
        {"key":"nullBinds","rule":{"kind":"boolean"},"default":false},
        {"key":"wRelease","rule":{"kind":"boolean"},"default":false},
        {"key":"autoRestartWhen","rule":{"kind":"choice","values":["off","pb","wr","ghost"]},"default":"off"},
        {"key":"autoRestartAction","rule":{"kind":"choice","values":["restart","sound"]},"default":"restart"},
        {"key":"hudPlace","rule":{"kind":"choice","values":["off","place","top"]},"default":"off"},
        {"key":"hudEdgeGlow","rule":{"kind":"boolean"},"default":false},
        {"key":"hudHiddenKeeps","rule":{"kind":"choice","values":["speedKeys","nothing"]},"default":"speedKeys"},
        {"key":"hudKeysOpacity","rule":{"kind":"number","min":0.2,"max":1,"whole":false},"default":1},
        {"key":"hudKeysPressed","rule":{"kind":"color"},"default":"#ffffff"},
        {"key":"hudKeysIdle","rule":{"kind":"color"},"default":"#9aa3b2"},
        {"key":"hudKeysRowsWasd","rule":{"kind":"boolean"},"default":true},
        {"key":"hudKeysRowsActions","rule":{"kind":"boolean"},"default":true},
        {"key":"hudKeysRowsMouse","rule":{"kind":"boolean"},"default":true},
        {"key":"hudStrafeTrainerStyle","rule":{"kind":"choice","values":["classic","detailed","minimal"]},"default":"classic"},
        {"key":"hudStrafeTrainerFollow","rule":{"kind":"boolean"},"default":false},
        {"key":"hudStrafeTrainerZone","rule":{"kind":"number","min":2,"max":30,"whole":true},"default":10},
        {"key":"hudStrafeTrainerHeight","rule":{"kind":"number","min":0.5,"max":3,"whole":false},"default":1},
        {"key":"hudStrafeTrainerDimBelow","rule":{"kind":"number","min":0,"max":90,"whole":true},"default":0},
        {"key":"hudStrafeTrainerColor","rule":{"kind":"color"},"default":"#ffffff"},
        {"key":"hudStrafeTrainerShowPace","rule":{"kind":"boolean"},"default":true},
        {"key":"hudStrafeTrainerSound","rule":{"kind":"boolean"},"default":false},
        {"key":"hudSsjChat","rule":{"kind":"boolean"},"default":false},
        {"key":"hudJhudSync","rule":{"kind":"boolean"},"default":true},
        {"key":"hudJhudJss","rule":{"kind":"boolean"},"default":false},
        {"key":"hudJhudAnalyzer","rule":{"kind":"boolean"},"default":false},
        {"key":"hudJhudSpeedColors","rule":{"kind":"number","min":1,"max":16,"whole":true},"default":6},
        {"key":"hudJhudCutoff","rule":{"kind":"number","min":0,"max":30,"whole":true},"default":0},
        {"key":"hudJhudColorsReallyBad","rule":{"kind":"color"},"default":"#ff0000"},
        {"key":"hudJhudColorsBad","rule":{"kind":"color"},"default":"#ffa500"},
        {"key":"hudJhudColorsMeh","rule":{"kind":"color"},"default":"#00ff00"},
        {"key":"hudJhudColorsGood","rule":{"kind":"color"},"default":"#00ffff"},
        {"key":"hudJhudColorsReallyGood","rule":{"kind":"color"},"default":"#ffffff"},
        {"key":"ghostCompare","rule":{"kind":"choice","values":["auto","pb","wr","custom"]},"default":"auto"},
        {"key":"hudSsjFieldsSpeed","rule":{"kind":"boolean"},"default":true},
        {"key":"hudSsjFieldsDiff","rule":{"kind":"boolean"},"default":true},
        {"key":"hudSsjFieldsGain","rule":{"kind":"boolean"},"default":true},
        {"key":"hudSsjFieldsSync","rule":{"kind":"boolean"},"default":true},
        {"key":"hudSsjFieldsStrafes","rule":{"kind":"boolean"},"default":true},
        {"key":"hudSsjFieldsEff","rule":{"kind":"boolean"},"default":false},
        {"key":"hudSsjFieldsHeight","rule":{"kind":"boolean"},"default":false},
        {"key":"hudSsjFieldsTime","rule":{"kind":"boolean"},"default":false},
        {"key":"hudMovementFjtChat","rule":{"kind":"boolean"},"default":false},
        {"key":"hudMovementLj","rule":{"kind":"boolean"},"default":false},
        {"key":"hudMovementLjChat","rule":{"kind":"boolean"},"default":true},
        {"key":"triggersStyle","rule":{"kind":"choice","values":["filled","outline","bottom"]},"default":"filled"},
        {"key":"triggersThickness","rule":{"kind":"number","min":1,"max":6,"whole":false},"default":1},
        {"key":"triggersOpacity","rule":{"kind":"number","min":0,"max":1,"whole":false},"default":0.16},
        {"key":"triggersColorsTeleport","rule":{"kind":"color"},"default":"#ff4040"},
        {"key":"triggersColorsPush","rule":{"kind":"color"},"default":"#3d8bff"},
        {"key":"triggersColorsGravity","rule":{"kind":"color"},"default":"#3ddc84"},
        {"key":"triggersColorsOther","rule":{"kind":"color"},"default":"#ffd23d"},
        {"key":"triggersColorsClip","rule":{"kind":"color"},"default":"#b35cff"},
        {"key":"triggersColorsWall","rule":{"kind":"color"},"default":"#b4bac4"},
        {"key":"audioMusicMode","rule":{"kind":"choice","values":["always","menus","off"]},"default":"always"},
        {"key":"audioShuffle","rule":{"kind":"boolean"},"default":true},
        {"key":"audioPerfHud","rule":{"kind":"boolean"},"default":true}
    ])schema");
    const auto settings = native::default_settings();
    for (const auto &entry : cases) {
        const auto key = entry.at("key").get<std::string>();
        assert(settings.contains(key) && settings.at(key) == entry.at("default"));
        const auto &rule = entry.at("rule");
        const auto kind = rule.at("kind").get<std::string>();
        if (kind == "number") {
            const double low = rule.at("min");
            const double high = rule.at("max");
            native::patch_settings(settings, {{key, low}});
            native::patch_settings(settings, {{key, high}});
            assert(rejects_setting(settings, key, low - .01));
            assert(rejects_setting(settings, key, high + .01));
            if (rule.value("whole", false)) assert(rejects_setting(settings, key, low + .5));
        } else if (kind == "choice") {
            for (const auto &value : rule.at("values"))
                native::patch_settings(settings, {{key, value}});
            assert(rejects_setting(settings, key, "unknown"));
        } else if (kind == "color") {
            native::patch_settings(settings, {{key, "#abcdef"}});
            assert(rejects_setting(settings, key, "#gg0000"));
        } else {
            native::patch_settings(settings, {{key, !entry.at("default").get<bool>()}});
            assert(rejects_setting(settings, key, 1));
        }
    }
    // The website's default places leave every element at the native HUD's own place, at the native size.
    const auto classic = native::HudPreferences::from(settings);
    for (const auto id : native::web_hud_elements) {
        const auto &place = classic.layout[native::hud_index(id)];
        assert(place && !place->placed && std::abs(place->scale - 1) < 1e-6f);
    }
    auto legacy = native::patch_settings(
            settings, {{"hudLayout", {{"fps", {{"visible", true}}}, {"timer", {{"x", 50}, {"y", 70}}}}}}
    );
    assert(native::HudPreferences::from(legacy).layout[native::hud_index("fps")]->visible);
    assert(native::HudPreferences::from(legacy).layout[native::hud_index("timer")]->placed);
    // Showing an element keeps a v0.5.1 placement; moving the timer with the website's layout replaces its own.
    auto web = settings.at("hudLayoutWeb");
    web["graph"]["on"] = true;
    assert(native::patch_settings(legacy, {{"hudLayoutWeb", web}}).at("hudLayout") == legacy.at("hudLayout"));
    web["timer"]["x"] = -.05;
    const auto modern = native::patch_settings(legacy, {{"hudLayoutWeb", web}});
    assert(modern.at("hudLayoutWeb") == web && !modern.at("hudLayout").contains("timer"));
    assert(modern.at("hudLayout").contains("fps"));
    const auto moved = native::HudPreferences::from(modern).layout[native::hud_index("timer")];
    assert(moved && moved->placed && moved->anchored);
    const auto file = std::filesystem::temp_directory_path() / "bunnyhop-polish-settings.json";
    native::save_settings(file, legacy);
    const auto reloaded = native::load_settings(file);
    assert(reloaded.at("hudLayout") == legacy.at("hudLayout"));
    assert(reloaded.at("hudLayoutWeb") == legacy.at("hudLayoutWeb"));
    assert(native::HudPreferences::from(reloaded).layout[native::hud_index("fps")]->visible);
    std::filesystem::remove(file);
    assert(native::patch_settings(settings, legacy).at("hudLayout") == legacy.at("hudLayout"));
    const auto capabilities = native::native_capabilities();
    for (const auto &id : native::web_hud_elements)
        assert(std::find(capabilities.begin(), capabilities.end(), "hud:" + std::string(id)) != capabilities.end());
    std::cout << "Web settings schema: 55 exact defaults, choices and numeric/color/boolean boundaries\n";
}

void test_defaults_and_saved_settings() {
    const auto defaults = native::default_settings();
    assert(defaults["volume"] == .8 && defaults["musicVolume"] == .5 && defaults["sfxVolume"] == .8);
    assert(defaults["ambienceVolume"] == .7 && defaults["uiVolume"] == .6);
    assert(defaults["wind"] == false && defaults["ghostAudio"] == false);
    assert(defaults["keysStyle"] == "keycaps" && defaults["jumpStats"] == false);
    assert(defaults["crosshairColor"] == "#4dff6a" && defaults["crosshairGap"] == 4);
    assert(defaults["fpsLimit"] == 1000);
    assert(defaults["hudLayoutWeb"]["fps"]["on"] == false);
    assert(defaults["hudLayoutWeb"].size() == 27);
    assert(defaults["hudLayoutWeb"]["jhud"]["on"] == false && defaults["hudLayoutWeb"]["ghostSpeed"]["on"] == false);
    assert(defaults["ghostOpacity"] == .55 && defaults["strafeTrainerSmoothing"] == 8);
    assert(defaults["strafeTrainerHints"] == false);
    const auto &binds = defaults["binds"];
    assert(binds["turnFast"] == native::Json::array({"ArrowUp"}));
    assert(binds["noclip"] == native::Json::array({"KeyZ"}));
    assert(binds["thirdPerson"] == native::Json::array({"KeyT"}) && binds["showClips"].empty());
    assert(binds["duck"] == native::Json::array({"ControlLeft"}));
    for (const auto &[action, key] : std::array<std::pair<const char *, const char *>, 5>{
                 {{"flashlight", "KeyL"},
                  {"hudEditor", "F2"},
                  {"gunMenu", "Digit7"},
                  {"setStart", "Digit4"},
                  {"nextTrack", "KeyP"}}
         })
        assert(binds[action] == native::Json::array({key}));
    const auto directory = std::filesystem::temp_directory_path() / "bunnyhop-hud-saved-defaults";
    std::filesystem::create_directories(directory);
    const auto file = directory / "settings.json";
    const native::Json saved = {
            {"volume", .65},
            {"wind", true},
            {"ghostAudio", true},
            {"jumpStats", true},
            {"keysStyle", "classic"},
            {"crosshairGap", 3},
            {"ghostOpacity", .4},
            {"binds", {{"turnFast", {"Mouse4"}}, {"noclip", {"Backquote"}}, {"showClips", {"KeyT"}}}}
    };
    std::ofstream(file) << saved;
    const auto loaded = native::load_settings(file);
    for (const auto &[key, value] : saved.items()) {
        if (key != "binds") assert(loaded[key] == value);
    }
    for (const auto &[key, value] : saved["binds"].items())
        assert(loaded["binds"][key] == value);
    std::filesystem::remove_all(directory);
    for (const auto &key : native::hud_capabilities())
        assert(defaults.contains(key.get<std::string>()) || key == "movementStats" || key == "longjump"
               || key == "triggerMenu");
}

void test_layouts_and_options() {
    const auto defaults = native::default_settings();
    for (unsigned anchor = 0; anchor < 9; ++anchor) {
        const native::HudPlace place{true, true, anchor, .01f, -.02f, 1.5f};
        const auto rect = place.rect(1000, 800, 100, 20);
        const float horizontal = float(anchor % 3) / 2;
        const float vertical = float(anchor / 3) / 2;
        assert(std::abs(rect.x + horizontal * rect.width - (horizontal + .01f) * 1000) < .001f);
        assert(std::abs(rect.y + vertical * rect.height - (vertical - .02f) * 800) < .001f);
    }
    for (const auto &id : native::hud_elements) {
        const auto changed = native::patch_settings(
                defaults, {{"hudLayout", {{id, {{"a", 7}, {"x", -.1}, {"y", -.2}, {"s", 1.25}, {"on", false}}}}}}
        );
        const auto options = native::HudPreferences::from(changed);
        const auto &place = options.layout[native::hud_index(id)];
        assert(place && place->anchored && !place->visible && place->scale == 1.25f);
    }
    for (const auto &invalid : native::Json::array(
                 {{{"hudLayout", {{"timer", {{"a", 9}, {"x", 0}, {"y", 0}}}}}},
                  {{"hudLayout", {{"timer", {{"a", 4}, {"x", 0}, {"y", 0}, {"s", 0}}}}}},
                  {{"hudHiddenKeeps", "all"}},
                  {{"hudKeysOpacity", 1.1}},
                  {{"hudKeysPressed", "red"}},
                  {{"hudStrafeTrainerZone", 0}},
                  {{"hudStrafeTrainerStyle", "unknown"}},
                  {{"autoRestartWhen", "all"}}}
         )) {
        bool rejected = false;
        try {
            native::patch_settings(defaults, invalid);
        } catch (const std::exception &) {
            rejected = true;
        }
        assert(rejected);
    }
    const auto beginner = native::patch_settings(defaults, native::trainer_preset("beginner"));
    assert(beginner["hudStrafeTrainerStyle"] == "detailed" && beginner["strafeTrainerSmoothing"] == 12);
    assert(native::trainer_preset("strict")["hudStrafeTrainerZone"] == 5);
    for (const auto preset : {"beginner", "standard", "strict"}) {
        const auto enabled = native::patch_settings(defaults, native::trainer_preset(preset));
        assert(native::HudPreferences::from(enabled).trainer_enabled);
    }
}

// Pride flags draw from the glyph sheet, and an unknown code draws no flag and leaves no gap; a pride code is never
// cut to two letters (that would be Puerto Rico's flag).
void test_pride_flags() {
    const unsigned trans = native::flag_glyph("PRIDE-TRANS");
    assert(trans && trans == native::sheet_glyph("PRIDE-TRANS") && trans != native::flag_glyph("PR"));
    assert(native::flag_glyph("PRIDE-RAINBOW") && native::flag_glyph("PRIDE-RAINBOW") != trans);
    // The website keeps Rainbow and Transgender only; a retired code draws no flag.
    for (const auto code : {"PRIDE-XX", "PRIDE-", "pride-trans", "PRIDE-TRANS2", "peak-9", "PRIDE-PROGRESS"})
        assert(!native::flag_glyph(code));
    assert(native::flag_code("PRIDE-TRANS") == "PRIDE-TRANS" && native::flag_code("PRIDE-XX").empty());
    const auto board = std::make_unique<native::HudScoreboard>();
    board->contract(
            {{"head", {{"room", "Flags"}, {"map", "bhop_test"}, {"tier", 2}, {"max", 8}}},
             {"rows",
              native::Json::array(
                      {{{"slot", 1}, {"name", "Proud"}, {"country", "PRIDE-TRANS"}},
                       {{"slot", 2}, {"name", "Newer"}, {"country", "PRIDE-XX"}},
                       {{"slot", 3}, {"name", "Country"}, {"country", "us"}}}
              )}}
    );
    std::set<std::string> flags;
    for (size_t i = 0; i < board->count; ++i)
        flags.insert(board->rows[i].country);
    assert(flags == std::set<std::string>({"PRIDE-TRANS", "", "us"}));
    DrawProbe probe;
    native::draw_scoreboard(probe, 1280, 720, 100, *board, 0, 0);
    assert(probe.flags == 3);
    const auto line = native::chat_decoration({{"nativeCountry", "PRIDE-RAINBOW"}});
    assert(line.country == "PRIDE-RAINBOW");
    assert(native::chat_decoration({{"country", "PRIDE-TRANS"}}).country == "PRIDE-TRANS");
    assert(native::chat_decoration({{"nativeCountry", "PRIDE-XX"}}).country.empty());
}

// The peak mark after a name is drawn from its own picture; an unknown peak keeps the plain badge.
void test_peak_marks() {
    const auto look = native::host_name_appearance(
            nullptr,
            native::Json::array(
                    {{{"id", "verified"}, {"name", "Verified"}},
                     {{"id", "peak-10"}, {"name", "Cleared a T10 map"}},
                     {{"id", "peak-12"}, {"name", "Cleared a T12 map"}}}
            )
    );
    assert(look.badge_count == 3);
    assert(look.badges[0].glyph == native::NameMark::verified && !look.badges[0].sheet);
    assert(look.badges[1].sheet == native::sheet_glyph("peak-10") && look.badges[1].sheet);
    assert(look.badges[2].glyph == native::NameMark::badge && !look.badges[2].sheet);
    assert(native::name_badge_color(look.badges[1], 0) == native::NameColor({1, 1, 1, 1}));
}

// hud-glyphs.json as the build writes it; anything this build doesn't place, or of the wrong size, is skipped.
void test_glyph_sheet() {
    const std::string cell(native::sheet_glyph_bytes, '\x7f');
    const auto encoded = native::base64(cell);
    const auto glyphs = native::read_glyph_sheet(
            {{"cell", 32},
             {"glyphs",
              {{"peak-9", encoded},
               {"PRIDE-TRANS", encoded},
               {"PRIDE-NEW", encoded},
               {"peak-8", native::base64("short")},
               {"PRIDE-ACE", 7}}}}
    );
    assert(glyphs.size() == 2);
    std::set<unsigned> cells;
    for (const auto &glyph : glyphs) {
        cells.insert(glyph.cell);
        assert(glyph.rgba.size() == native::sheet_glyph_bytes && glyph.rgba[5] == 0x7f);
    }
    assert(cells == std::set<unsigned>({native::sheet_glyph("peak-9"), native::sheet_glyph("PRIDE-TRANS")}));
    assert(native::read_glyph_sheet({{"cell", 16}, {"glyphs", {{"peak-9", encoded}}}}).empty());
    assert(native::read_glyph_sheet("not a sheet").empty());
    assert(native::load_glyph_sheet("missing-hud-glyphs.json").empty());
}

// The Tab board's tier tag reads T1–T10 like the website, and a tier the scale doesn't have never breaks it.
void test_scoreboard_tiers() {
    const auto board = std::make_unique<native::HudScoreboard>();
    for (const auto &[raw, label] :
         {std::pair{8, "T8"},
          std::pair{9, "T9"},
          std::pair{10, "T10"},
          std::pair{11, "T10"},
          std::pair{0, "T?"},
          std::pair{-3, "T?"}}) {
        board->contract(
                {{"head", {{"room", "Tiers"}, {"map", "bhop_tomb2"}, {"tier", raw}, {"max", 8}}},
                 {"rows", native::Json::array()}}
        );
        DrawProbe probe;
        native::draw_scoreboard(probe, 1280, 720, 100, *board, 0, 0);
        assert(probe.has(label));
        assert(!probe.has("T7+"));
    }
    assert(native::tier_name(8) == "Brutal" && native::tier_name(9) == "Nightmare");
    assert(native::tier_name(10) == "Impossible" && native::tier_name(0) == "Unrated");
    const auto pink = native::tier_color(8), white = native::tier_color(10), unrated = native::tier_color(0);
    assert(pink[0] == 1 && std::abs(pink[1] - 110 / 255.f) < 1e-6f && std::abs(pink[2] - 199 / 255.f) < 1e-6f);
    assert(std::abs(white[0] - 242 / 255.f) < 1e-6f && white[2] == 1);
    assert(native::tier_color(42) == white && unrated == native::tier_color(-1));
}

void test_scoreboard_and_names() {
    const auto board_owner = std::make_unique<native::HudScoreboard>();
    auto &board = *board_owner;
    board.contract(
            {{"head", {{"room", "Test room"}, {"map", "bhop_test"}, {"tier", 8}, {"max", 16}}},
             {"rows",
              native::Json::array(
                      {{{"slot", 1},
                        {"name", "First"},
                        {"style", "autohop"},
                        {"pb", 12.345},
                        {"country", "US"},
                        {"status", "0:13.000"},
                        {"statusKind", "running"},
                        {"host", true},
                        {"rank", {{"name", "Gold"}, {"color", "#ffc53d"}}},
                        {"nameColor", "rose"},
                        {"nameColor2", "aqua"},
                        {"nameEffect", "paint"},
                        {"supporter", true},
                        {"verified", true},
                        {"special", {"mapper", "contributor"}}},
                       {{"slot", 2}, {"name", "Spectator"}, {"statusKind", "spec"}, {"status", "SPEC -> First"}}}
              )}}
    );
    assert(board.count == 2 && board.rows[0].pb == 12.345 && board.rows[1].spectator);
    assert(board.rows[0].look.marks & (1u << unsigned(native::NameMark::mapper)));
    const auto start = native::name_ink(board.rows[0].look, 0, 0);
    const auto end = native::name_ink(board.rows[0].look, 1, 0);
    assert(start != end && start[0] == 1);
    assert(native::flag_glyph("US") == native::flag_glyph("us"));
    assert(!native::flag_glyph("USA") && !native::flag_glyph("?S"));
    for (const auto size : {std::pair{1280, 720}, std::pair{1920, 1080}, std::pair{720, 900}}) {
        DrawProbe probe;
        {
            NoAllocations no_allocations;
            native::draw_scoreboard(probe, size.first, size.second, 100, board, 1, 0);
        }
        assert(probe.has("Test room") && probe.has("T8") && probe.has("00:12.345") && probe.has("Normal"));
        // Spectators are listed under the table, as on the website.
        assert(probe.has("Spectating: ") && probe.has("Spectator -> First"));
        assert(probe.flags == 1 && probe.names == 1 && probe.avatars == 1);
        assert(probe.has("Bind a key to chat, N to spectate."));
    }
    native::HudLabel<48> time;
    native::format_hud_time(time, 16.731);
    assert(time.view() == "00:16.731");
    native::format_hud_time(time, 59.9996);
    assert(time.view() == "01:00.000");
    const std::array<float, 16> matrix = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 4};
    const float point[] = {0, 0, 0};
    const auto projected = native::project_name_tag(matrix.data(), point, 1000, 800);
    native::GraphicsView bars;
    bars.x = 200;
    bars.y = 100;
    bars.output_width = 600;
    bars.output_height = 600;
    const float offset_point[] = {1, 1, 0};
    const auto in_bars = native::project_name_tag(matrix.data(), offset_point, bars, 800, .5f);
    const auto local = native::project_name_tag(matrix.data(), offset_point, 600, 600);
    assert(in_bars && local);
    assert(std::abs((*in_bars)[0] - (200 + (*local)[0]) * 2) < .001f);
    assert(std::abs((*in_bars)[1] - (100 + (*local)[1]) * 2) < .001f);
    assert(projected && (*projected)[0] == 500 && (*projected)[1] == 400);
    const float hidden[] = {20, 0, 0};
    assert(!native::project_name_tag(matrix.data(), hidden, 1000, 800));
}

void test_merged_menu_contracts() {
    const native::Json marks = native::Json::array(
            {{{"id", "contributor"}, {"name", "Contributor"}},
             {{"id", "verified"}, {"name", "Verified"}},
             {{"id", "gifter-prism"}, {"name", "Prism Gifter"}, {"colors", {"#ffa8cb", "#6ff0f0"}}, {"animated", true}}}
    );
    const native::Json look = {{"color", "#ffa8cb"}, {"color2", "#6ff0f0"}, {"effect", "paint"}};
    const auto decoration = native::chat_decoration(
            {{"nativeName", look}, {"nativeMarks", marks}, {"nativeRankColor", "#ffc53d"}, {"nativeCountry", "us"}}
    );
    assert(decoration.appearance.badge_count == 3);
    assert(decoration.appearance.badges[0].glyph == native::NameMark::contributor);
    assert(decoration.appearance.badges[1].glyph == native::NameMark::verified);
    assert(decoration.appearance.badges[2].glyph == native::NameMark::gift);
    assert(decoration.appearance.effect == native::NameEffect::paint);
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    room.display_contract(
            {{"type", "scoreboard"},
             {"head", {{"room", "Decorated"}, {"map", "bhop_test"}, {"max", 16}}},
             {"rows",
              native::Json::array(
                      {{{"slot", 3},
                        {"name", "Runner"},
                        {"look", look},
                        {"marks", marks},
                        {"status", "00:16.731"},
                        {"statusKind", "running"},
                        {"running", {{"seconds", 16.731}, {"at", 100000.}}},
                        {"pb", 20.123}}}
              )}}
    );
    room.refresh_display(90);
    assert(room.display().count == 1 && room.display().rows[0].look.badge_count == 3);
    DrawProbe probe;
    {
        NoAllocations no_allocations;
        native::draw_scoreboard(probe, 1280, 720, 100, room.display(), 90, 100500);
    }
    assert(probe.has("00:17.231"));
    BhRunState run{};
    std::string style;
    room.spectator_run(run, style, 3, 90, 100500);
    assert(run.status == 1 && std::abs(run.seconds - 17.231) < 1e-8);
    room.display_contract(
            {{"type", "scoreboard"},
             {"head", {{"room", "Decorated"}, {"map", "bhop_test"}, {"chatKey", "U"}}},
             {"rows", native::Json::array()}}
    );
    DrawProbe keyed;
    native::draw_scoreboard(keyed, 1280, 720, 100, room.display(), 90, 100500);
    assert(keyed.has("U to chat, N to spectate."));
    room.display_contract({{"type", "scoreboard"}, {"head", nullptr}, {"rows", native::Json::array()}});
    assert(room.display().count == 0);
    auto settings = native::default_settings();
    for (const char *stat : {"offsets", "fjt", "lj"}) {
        settings =
                native::patch_settings(settings, native::movement_stat_patch(settings, {{"stat", stat}, {"on", true}}));
    }
    assert(settings["hudLayoutWeb"]["strafeOffsets"]["on"] == true);
    assert(settings["hudLayoutWeb"]["firstJump"]["on"] == true);
    assert(settings["hudLayoutWeb"]["longJump"]["on"] == true && settings["hudMovementLj"] == true);
    native::NativeTriggerMenu triggers;
    triggers.toggle();
    assert(triggers.key("Digit1", true, false) == "showTriggers");
    assert(triggers.key("Digit2", true, false) == "showClips");
    DrawProbe trigger_probe;
    {
        NoAllocations no_allocations;
        triggers.draw(trigger_probe, 1280, 720, 100, true, false);
    }
    assert(trigger_probe.has("Triggers: shown") && trigger_probe.has("Player clips: hidden"));
    assert(triggers.key("Digit0", true, false) && !triggers.open);
}

// The website's tag fades (player/tag.ts TagSight(2000, 3000), net/players.ts near-camera ramp).
void test_tag_sight_fades() {
    native::NameTagSights sights;
    const float eye[] = {0, 0, 0};
    auto clear = [](const float *) {
        return true;
    };
    auto blocked = [](const float *) {
        return false;
    };
    sights.begin(0, eye);
    const float close[] = {60, 0, 0}, ramp[] = {135, 0, 0}, distant[] = {2500, 0, 0}, gone[] = {3200, 0, 0};
    assert(sights.opacity(1, close, true, clear) == 0);
    assert(std::abs(sights.opacity(1, ramp, true, clear) - .5f) < 1e-5f);
    assert(std::abs(sights.opacity(1, distant, true, clear) - .5f) < 1e-5f);
    assert(sights.opacity(1, gone, true, clear) == 0);
    // Occlusion eases out over a fifth of a second and back in over an eighth.
    const float mid[] = {500, 0, 0};
    assert(sights.opacity(2, mid, false, clear) == 1);
    sights.begin(.1, eye);
    assert(std::abs(sights.opacity(2, mid, false, blocked) - .5f) < 1e-4f);
    sights.begin(.2, eye);
    assert(sights.opacity(2, mid, false, blocked) == 0);
    sights.begin(.32, eye);
    assert(std::abs(sights.opacity(2, mid, false, clear) - .8f) < 1e-4f);
}

void test_room_tag_detail() {
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    room.event(
            {{"generation", 1},
             {"id", "easy"},
             {"event",
              {{"t", "welcome"},
               {"you", 0},
               {"room", {{"name", "Easy"}}},
               {"map", {{"name", "bhop_eazy"}}},
               {"players",
                native::Json::array(
                        {{{"slot", 0}, {"name", "Me"}, {"style", "autohop"}},
                         {{"slot", 1}, {"name", "Scroller"}, {"style", "scroll"}}}
                )},
               {"metas", {{"1", {{"style", 6}, {"track", 0}, {"timer", 3}, {"timerTicks", 1673}, {"ping", 20}}}}}}}}
    );
    native::HudLabel<48> detail;
    room.tag_detail(1, 10, detail);
    assert(detail.view() == "SCR · 00:16.730");
    room.tag_detail(0, 10, detail);
    assert(detail.empty());
}

// Rooms from web 0.0.36 relay every wire style and a practice tag (room_styles.hpp).
void test_room_wire_styles() {
    // Heap-allocated: a room and a board are about 300 KB each, and Windows gives the main thread 1 MB of stack.
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    room.event(
            {{"generation", 1},
             {"id", "easy"},
             {"event",
              {{"t", "welcome"},
               {"you", 0},
               {"room", {{"name", "Easy"}}},
               {"map", {{"name", "bhop_eazy"}}},
               {"players",
                native::Json::array(
                        {{{"slot", 0}, {"name", "Me"}, {"style", "autohop"}},
                         {{"slot", 1}, {"name", "Back"}, {"style", "backwards"}},
                         {{"slot", 2}, {"name", "Inf"}, {"style", "infinite"}, {"practice", true}}}
                )},
               {"metas",
                {{"1", {{"style", 10}, {"track", 0}, {"timer", 1}, {"timerTicks", 0}, {"ping", 20}}},
                 {"2", {{"style", 9}, {"track", 0}, {"timer", 2}, {"timerTicks", 500}, {"ping", 20}}}}}}}}
    );
    native::HudLabel<48> detail;
    room.tag_detail(1, 10, detail);
    assert(detail.view() == "BW · start");
    room.tag_detail(2, 10, detail);
    assert(detail.view() == "INF · practice");
    room.event(
            {{"generation", 1}, {"id", "easy"}, {"event", {{"t", "player"}, {"slot", 2}, {"patch", {{"slow", 0.25}}}}}}
    );
    room.tag_detail(2, 10, detail);
    assert(detail.view() == "INF · practice · 0.25x");
    room.event(
            {{"generation", 1}, {"id", "easy"}, {"event", {{"t", "player"}, {"slot", 2}, {"patch", {{"slow", 0.5}}}}}}
    );
    room.tag_detail(2, 10, detail);
    assert(detail.view() == "INF · practice · 0.5x");
    room.event(
            {{"generation", 1},
             {"id", "easy"},
             {"event", {{"t", "player"}, {"slot", 2}, {"patch", {{"practice", false}}}}}}
    );
    room.tag_detail(2, 10, detail);
    assert(detail.view().starts_with("INF · 00:0"));
    const auto board_owner = std::make_unique<native::HudScoreboard>();
    auto &board = *board_owner;
    board.add({{"slot", 1}, {"name", "Back"}, {"style", "autohop"}}, {{"style", 10u}}, 0, 0);
    assert(board.rows[0].style == "backwards");
    board.add({{"slot", 2}, {"name", "Ad"}, {"style", "autohop"}}, {{"style", 11u}}, 0, 0);
    assert(board.rows[1].style == "adonly");
    board.add({{"slot", 3}, {"name", "Later"}, {"style", "zigzag"}}, {{"style", 12u}}, 0, 0);
    assert(board.rows[2].style == "zigzag");
    assert(native::score_style_label("adonly") == "A/D-Only");
    assert(native::score_style_label("backwards") == "Backwards");
    assert(native::score_style_label("infinite") == "Infinite");
    assert(native::score_style_label("zigzag") == "zigzag");
}

void test_tags_and_race_picker() {
    test_room_tag_detail();
    test_room_wire_styles();
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    std::array<native_render::Actor, 1> actors;
    actors[0].id = "1";
    actors[0].name = "Bunny";
    actors[0].opacity = 1;
    const std::array<float, 16> matrix = {.01f, 0, 0, 0, 0, .01f, 0, 0, 0, 0, .01f, 0, 0, 0, 0, 4};
    native::NameTagSights sights;
    const float eye[] = {0, 0, 900};
    sights.begin(0, eye);
    DrawProbe hidden;
    native::draw_name_tags(
            hidden,
            1280,
            720,
            100,
            matrix.data(),
            actors,
            room,
            sights,
            true,
            true,
            false,
            [](const float *) { return false; },
            0
    );
    assert(hidden.names == 0);
    DrawProbe visible;
    {
        NoAllocations no_allocations;
        native::draw_name_tags(
                visible,
                1280,
                720,
                100,
                matrix.data(),
                actors,
                room,
                sights,
                true,
                true,
                true,
                [](const float *) { return false; },
                0
        );
    }
    assert(visible.names == 1);
    test_tag_sight_fades();
    native::draw_ghost_name_tag(
            visible, 1280, 720, 100, matrix.data(), actors[0], "PB ghost", 16.731, "-0.020s", true, [](const float *) {
                return false;
            }
    );
    assert(visible.has("16.731s | -0.020s"));
    const auto board_owner = std::make_unique<native::HudScoreboard>();
    auto &board = *board_owner;
    board.count = 1;
    board.rows[0].name = "Opponent";
    board.rows[0].slot = 3;
    native::RacePicker picker;
    const std::array<BhZone, 2> zones = {BhZone{}, BhZone{0, 1, 0, {}, {}}};
    picker.open(board, zones);
    assert(picker.step == native::RacePicker::Step::player);
    assert(picker.key("Digit1", true, false));
    assert(picker.step == native::RacePicker::Step::track);
    assert(picker.key("Digit1", true, false));
    assert(picker.step == native::RacePicker::Step::style);
    assert(picker.key("Digit2", true, false));
    assert(picker.command.view() == "/race #3 legit 0");
    // Eleven styles (all but Segmented) take two pages: Backwards and A/D-Only on the first, Low Gravity, Infinite and
    // Auto-strafe on the second.
    const auto race_style = [&](const char *page_key, const char *pick) {
        picker.open(board, zones);
        picker.key("Digit1", true, false);
        picker.key("Digit1", true, false);
        if (page_key) picker.key(page_key, true, false);
        picker.key(pick, true, false);
        return std::string(picker.command.view());
    };
    assert(race_style(nullptr, "Digit7") == "/race #3 backwards 0");
    assert(race_style(nullptr, "Digit8") == "/race #3 adonly 0");
    assert(race_style("Digit9", "Digit1") == "/race #3 lowgrav 0");
    assert(race_style("Digit9", "Digit2") == "/race #3 infinite 0");
    assert(race_style("Digit9", "Digit3") == "/race #3 autostrafe 0");
    assert(race_style("Digit9", "Digit4").empty());
    assert(std::find(native::race_styles.begin(), native::race_styles.end(), "segmented") == native::race_styles.end());
}

void test_ghost_progress() {
    const auto extras_owner = std::make_unique<native::HudExtras>();
    auto &extras = *extras_owner;
    extras.ghost(
            {{"map", "test"},
             {"style", "autohop"},
             {"track", 0u},
             {"startTick", 10u},
             {"endTick", 100u},
             {"settings", {{"tickInterval", .01}}}}
    );
    assert(extras.ghost_seconds && *extras.ghost_seconds == .9);
    extras.ghost(
            {{"map", "test"},
             {"style", "autohop"},
             {"track", 0u},
             {"timeMs", 895u},
             {"startTick", 10u},
             {"endTick", 100u},
             {"settings", {{"tickInterval", .01}}}}
    );
    assert(extras.ghost_seconds && *extras.ghost_seconds == .895);
    assert(extras.ghost_target("test", "autohop", 0, true) == extras.ghost_seconds);
    assert(!extras.ghost_target("other", "autohop", 0, true));
    assert(!extras.ghost_target("test", "autohop", 0, false));
    BhCmd command{};
    command.buttons = native::forward | native::jump;
    extras.ghost_keys(&command);
    assert(extras.have_ghost && extras.ghost_buttons == command.buttons);
    extras.show_ghost_split(-.025, -.025);
    assert(extras.ghost_delta.view() == "-0.025s" && extras.ghost_ahead);
    extras.show_ghost_split(.1, -.5);
    assert(extras.ghost_delta.view() == "+0.100s" && !extras.ghost_ahead);
    assert(extras.ghost_tag_delta.view() == "-0.500s");
    // Exactly level reads ahead, as on the website.
    extras.show_ghost_split(0., 0.);
    assert(extras.ghost_delta.view() == "+0.000s" && extras.ghost_ahead);
    extras.ghost_keys(nullptr);
    extras.show_ghost_split(std::nullopt, std::nullopt);
    assert(!extras.have_ghost && extras.ghost_delta.empty() && !extras.ghost_ahead && extras.ghost_tag_delta.empty());
    extras.leaderboard(4, 3);
    assert(extras.place.view() == "#4 · top 3%");
    extras.leaderboard(0);
    assert(extras.place.empty());
}

native::Json earned_beat(unsigned id, const char *kind, unsigned ms, const char *name) {
    return {{"id", id},
            {"kind", kind},
            {"ms", ms},
            {"name", name},
            {"lines", native::Json::array({"what it was for"})},
            {"cues", native::Json::array({{{"id", std::string("cue_") + kind}, {"ms", 100}}})}};
}

// The website's hud/earned-plan.ts EarnedSequence and test/earned.test.ts: order, waits, and what a restart cuts off.
void test_earned_rows() {
    using native::Json;
    const auto rows_owner = std::make_unique<native::EarnedRows>();
    auto &rows = *rows_owner;
    std::vector<std::string> played;
    const auto play = [&](std::string_view id, float, float) {
        played.emplace_back(id);
    };
    const auto landed = [&](unsigned id) {
        for (size_t i = 0; i < rows.size(); ++i)
            if (rows[i].id == id) return rows[i].landed >= 0;
        return false;
    };
    const Json run = Json::array({earned_beat(1, "level", 850, "Level up"), earned_beat(2, "item", 1100, "Nebula")});
    const Json standing = Json::array({earned_beat(3, "overall", 1000, ""), earned_beat(4, "title", 1700, "Elite")});
    rows.begin(7, run, 10, false);
    rows.tick(10.8, false, false, play);
    assert(!landed(1) && !landed(3));
    // The level waits for the standing, which takes its places first.
    rows.tick(11, false, false, play);
    assert(!landed(1));
    rows.standing(standing, nullptr);
    rows.tick(11.1, false, false, play);
    assert(landed(3) && !landed(4) && played.empty());
    rows.tick(11.25, false, false, play);
    assert(played.size() == 1 && played[0] == "cue_overall");
    rows.tick(12.15, false, false, play);
    assert(landed(4) && !landed(1));
    // A restart now: everything stops, and the two that had no turn are handed back once.
    rows.stop();
    const auto left = rows.take_left();
    assert(left && left->generation == 7 && left->count == 2 && left->ids[0] == 1 && left->ids[1] == 2);
    assert(!rows.take_left() && !rows.size());
    played.clear();
    rows.tick(20, false, false, play);
    assert(played.empty());
    // No standing: the rest goes on without it after a moment. A world record's own tune gets longer.
    rows.begin(8, run, 30, true);
    rows.tick(32.1, false, false, play);
    assert(!landed(1));
    rows.tick(32.3, false, false, play);
    assert(landed(1) && !landed(2));
    // Behind the menu the rows are just there, without sounds.
    played.clear();
    rows.tick(33.2, true, false, play);
    assert(landed(2) && rows[1].still && played.empty());
    rows.stop();
    assert(!rows.take_left());
    // An achievement the verdict had missed joins a row that is still to come, else it follows as its own.
    const Json merge{
            {"replaces", 1u},
            {"joined", earned_beat(5, "achievement", 1100, "2 achievements")},
            {"own", earned_beat(6, "achievement", 1100, "Night Owl")}
    };
    const Json first = Json::array({earned_beat(1, "achievement", 1100, "First Hop")});
    rows.begin(9, first, 40, false);
    rows.standing(Json::array(), merge);
    assert(rows.size() == 1 && rows[0].id == 5 && rows[0].name.view() == "2 achievements");
    rows.begin(10, first, 50, false);
    rows.tick(53, false, true, play);
    rows.standing(Json::array(), merge);
    assert(rows.size() == 2 && rows[1].id == 6);
}

void test_result_card_rows() {
    using native::Json;
    const auto result_owner = std::make_unique<native::HudResult>();
    auto &result = *result_owner;
    const auto silent = [](std::string_view, float, float) {
    };
    result.restart_bind("KeyR");
    result.finish(4, 12.345, 1, 13, true);
    // Not this run's: nothing changes, and its rows are handed back for a card later.
    result.earned_message(
            "runEarned",
            {{"generation", 3u}, {"beats", Json::array({earned_beat(9, "level", 850, "Level up")})}},
            2,
            true
    );
    const auto refused = result.earned.take_left();
    assert(refused && refused->count == 1 && refused->ids[0] == 9 && !result.xp);
    assert(!result.press("Enter", 2));
    result.earned_message(
            "runNext",
            {{"generation", 4u},
             {"map", "bhop_easyhop"},
             {"tier", "T1"},
             {"detail", "Next map, record 00:41.747"},
             {"behind", "0.120 s behind Rose, #3"}},
            2,
            true
    );
    result.service({{"generation", 4}, {"status", "verified"}, {"pb", true}, {"rank", 3u}, {"prevRank", 16u}}, 3);
    auto item = earned_beat(2, "item", 1100, "Nebula");
    item["code"] = "KeyE";
    item["key"] = "E";
    item["side"] = "Equip";
    auto overall = earned_beat(1, "overall", 1000, "");
    overall["from"] = 1240u;
    overall["to"] = 1228u;
    overall["way"] = {{"was", .2}, {"now", .5}, {"from", "Gold"}, {"to", "39 points to Elite"}};
    result.earned_message(
            "runEarned",
            {{"generation", 4u},
             {"points", 120u},
             {"xp", 450u},
             {"xpNext", "90 XP to level 14"},
             {"beats", Json::array({item})}},
            3,
            true
    );
    result.earned_message("runStanding", {{"generation", 4u}, {"beats", Json::array({overall})}}, 3.5, true);
    assert(!result.press("KeyE", 3.6));
    for (double now = 3.5; now < 9; now += .05)
        result.earned.tick(now, false, false, silent);
    DrawProbe probe;
    {
        NoAllocations no_allocations;
        native::draw_result(probe, 1280, 720, 100, result, 9);
    }
    for (const auto *text :
         {"Map rank #16 → #3",
          "+120 pts",
          "+450 XP",
          "90 XP to level 14",
          "#1,228",
          "39 points to Elite",
          "Nebula",
          "Equip",
          "Go again",
          "0.120 s behind Rose, #3",
          "bhop_easyhop",
          "Next map, record 00:41.747"})
        assert(probe.has(text));
    assert(!probe.has("R to go again"));
    // Everything stays on the screen at the largest HUD scale too.
    for (const auto &[width, height] : {std::pair{1280, 720}, std::pair{1920, 1080}, std::pair{2560, 1440}})
        for (const float percent : {50.f, 100.f, 175.f}) {
            const native::HudGeometry geometry(width, height, percent);
            assert(native::result_bottom(geometry, result, 9) <= geometry.height);
        }
    // The item's key works once, then says how it went; Enter works once.
    const auto equip = result.press("KeyE", 9);
    assert(equip && !equip->next && equip->item == 2 && !result.press("KeyE", 9));
    result.earned_message("runWorn", {{"generation", 4u}, {"id", 2u}, {"ok", false}}, 9, true);
    DrawProbe worn;
    native::draw_result(worn, 1280, 720, 100, result, 9.1);
    assert(worn.has("Couldn't equip it"));
    const auto next = result.press("Enter", 9);
    assert(next && next->next && !result.press("Enter", 9));
    assert(native::result_press_script(*equip) == "window.bunnyhopNativeMenu?.onResultEquip?.(2)");
    // A restart takes the card, its keys and its rows away at once.
    result.reset();
    assert(!result.visible(9.2) && !result.next.offered && !result.earned.take_left());
    // Nothing to see while the HUD is hidden: all of it is told later.
    result.finish(5, 12, 20, 13, true);
    result.earned_message("runEarned", {{"generation", 5u}, {"beats", Json::array({item})}}, 21, false);
    assert(result.earned.take_left()->count == 1);
    // The card for that comes after standing still for a moment, counted from when it was asked for.
    native::LaterCard later;
    assert(!later.take(30, true) && !later.take(40, true));
    later.set({{"title", "New finish: Nebula"}, {"text", "For Tier 4"}, {"sound", "unlock"}});
    assert(!later.take(41, true) && !later.take(43, true) && !later.take(43.4, false) && !later.take(44, true));
    assert(!later.take(46.4, true) && later.take(46.6, true) && !later.take(60, true));
}

void test_results_toasts_and_room_widgets() {
    const auto result_owner = std::make_unique<native::HudResult>();
    auto &result = *result_owner;
    result.finish(4, 12.345, 1, 13, true);
    assert(result.delta && *result.delta < 0 && result.stamp == native::ResultStamp::pending);
    assert(result.status_line.view() == "Submitting…");
    result.service({{"generation", 3}, {"status", "verified"}, {"announcer", "wr"}}, 1.5);
    assert(result.stamp == native::ResultStamp::pending);
    result.service({{"generation", 4}, {"status", "uploading"}}, 1.5);
    assert(result.status_line.view() == "Verifying replay…");
    result.service(
            {{"generation", 4}, {"status", "verified"}, {"announcer", "wr"}, {"rank", 1u}, {"rankOf", 603u}}, 1.5
    );
    assert(result.status_line.view() == "Map rank #1 of 603" && result.record_started == 1.5);
    assert(result.daily_line.empty());
    result.service(
            {{"generation", 4},
             {"status", "verified"},
             {"announcer", "wr"},
             {"rank", 1u},
             {"daily", "Daily Challenge: 1st of 40"},
             {"dailyGood", true}},
            1.5
    );
    assert(result.daily_line.view() == "Daily Challenge: 1st of 40" && result.daily_good);
    result.restart_bind("KeyR");
    DrawProbe result_probe;
    {
        NoAllocations no_allocations;
        native::draw_result(result_probe, 1280, 720, 100, result, 2);
    }
    // Confetti goes under the words; the hint waits two seconds.
    assert(result_probe.has("World record") && result_probe.has("Map rank #1"));
    assert(result_probe.has("Daily Challenge: 1st of 40"));
    assert(!result_probe.has("R to go again") && !result_probe.particle_after_text);
    DrawProbe settled_probe;
    native::draw_result(settled_probe, 1280, 720, 100, result, 3.5);
    assert(settled_probe.has("R to go again"));
    result.restart_bind("");
    DrawProbe unbound_probe;
    native::draw_result(unbound_probe, 1280, 720, 100, result, 3.5);
    assert(!unbound_probe.has("to go again"));
    // It stays until the next attempt, as on the website.
    assert(result.visible(600));
    result.service({{"generation", 4}, {"status", "rejected"}}, 2);
    assert(result.status_bad && native::result_word(result).empty());
    result.finish(6, 10, 3, 12.5, true);
    result.service({{"generation", 6}, {"status", "verified"}, {"rank", 3u}, {"prevRank", 16u}}, 3);
    assert(result.status_line.view() == "Map rank #16 → #3");
    result.service({{"generation", 6}, {"status", "verified"}, {"rank", 3u}, {"prevRank", 3u}}, 3);
    assert(result.status_line.view() == "Map rank #3");
    result.finish(5, 0.05, 3, 12.5, true);
    result.too_short(native::too_short_line);
    assert(!result.delta && native::result_word(result).empty());
    assert(result.status_bad && result.status_line.view() == "Under 0.1 s, too short to count");
    // The reason, not that there is one: the server's, the run service's, or neither.
    result.finish(7, 10, 3, 12.5, true);
    const auto line = [&](native::Json message) {
        message["generation"] = 7;
        result.service(message, 3);
        return result.status_line.view();
    };
    assert(line({{"status", "rejected"}, {"id", "r1"}, {"message", "start zone left at 412 u/s"}})
           == "Not accepted: start zone left at 412 u/s.");
    assert(line({{"status", "rejected"}, {"id", "r1"}}) == "Not accepted: the replay didn't check out.");
    assert(line({{"status", "rejected"}, {"message", "run is 7 ticks, under the 10-tick minimum"}})
           == "Not submitted: run is 7 ticks, under the 10-tick minimum.");
    assert(line({{"status", "kept"},
                 {"message",
                  "The server refused this run: this map build has been superseded. Replay remains in your local "
                  "native archive."}})
           == "The server refused this run: this map build has been superseded.");
    assert(line({{"status", "kept"},
                 {"sendsLater", true},
                 {"message", "The replay could not reach the server. It uploads by itself once the server answers."}})
           == "The replay could not reach the server. It uploads by itself later.");
    assert(line({{"status", "kept"}}) == "Saved on this device.");
    assert(line({{"status", "rejected"}, {"message", std::string(300, 'x')}}).ends_with("x…"));
    // The next attempt doesn't take the card's verdict away. Once the card is gone, a run that didn't make it says so.
    const native::Json refused{{"generation", 7}, {"status", "rejected"}, {"id", "r1"}, {"message", "bad clock"}};
    assert(!native::earlier_run_toast(result, refused, 4));
    result.reset();
    assert(native::earlier_run_toast(result, refused, 60) == "Earlier run. Not accepted: bad clock.");
    result.finish(8, 10, 61, 12.5, true);
    assert(native::earlier_run_toast(result, refused, 62) == "Earlier run. Not accepted: bad clock.");
    assert(!native::earlier_run_toast(result, {{"generation", 7}, {"status", "verified"}}, 62));
    result.failed("Not submitted.");
    assert(result.status_bad && native::result_word(result).empty());
    native::Toasts toasts;
    for (unsigned i = 0; i < 8; ++i)
        toasts.push(std::to_string(i), 1);
    assert(toasts.count == 5 && toasts.items[0].text.view() == "3");
    DrawProbe toast_probe;
    native::draw_toasts(toast_probe, 1280, 720, 100, toasts, 2);
    assert(toast_probe.texts == 5);
    const auto room_owner = std::make_unique<native::RoomState>();
    auto &room = *room_owner;
    room.vote = {
            {"options", {{{"map", "bhop_a"}}, {{"extend", true}, {"minutes", 10}}}},
            {"counts", native::Json::array({3u, 1u})},
            {"endsAt", 12000}
    };
    room.refresh_vote();
    room.voted(1);
    DrawProbe vote_probe;
    native::draw_vote(vote_probe, 1280, 720, 100, room.vote_display, 2000);
    assert(vote_probe.has("10s") && vote_probe.has("[3]") && vote_probe.has("Extend 10 minutes")
           && vote_probe.has("<"));
    native::RaceDisplay race;
    race.state = native::RaceDisplay::State::challenge;
    race.recipient = true;
    race.deadline = 12000;
    DrawProbe race_probe;
    native::draw_race(race_probe, 1280, 720, 100, race, 2000);
    assert(race_probe.has("1. Accept") && race_probe.has("2. Decline"));
}

void test_movement_widgets_and_restart() {
    auto settings = native::default_settings();
    for (const char *id : {"startPre", "strafeOffsets", "firstJump", "longJump", "sync", "ghostKeys"})
        settings["hudLayout"][id] = {{"a", 4}, {"x", 0}, {"y", .1}, {"s", 1}, {"on", true}};
    settings["hudMovementLj"] = true;
    auto options = native::HudPreferences::from(settings);
    native::MovementHud movement;
    movement.start_pre.assign("Start Pre 280");
    movement.offset.assign("Offset -1");
    movement.first_jump.assign("FJT 0 ticks");
    movement.long_jump.assign("LJ 275.50");
    const auto extras_owner = std::make_unique<native::HudExtras>();
    auto &extras = *extras_owner;
    extras.contract({{"pb", 12.345}, {"spectators", {"Watcher"}}, {"ghostButtons", native::left}});
    extras.show_world_record(11.9);
    assert(extras.pb.view() == "PB 12.345s" && extras.world_record.view() == "WR 11.900s");
    BhRunState run{};
    run.track = 1;
    run.split_count = 3;
    DrawProbe probe;
    native::draw_movement_widgets(
            probe,
            [](const char *, float x, float y) { return std::array{x, y}; },
            options,
            movement,
            extras,
            run,
            1600,
            900,
            true,
            2
    );
    for (const auto label : {"Start Pre", "Offset -1", "FJT", "LJ 275.50", "Watcher", "Practice", "Stage", "Ghost"})
        assert(probe.has(label));
    // The practice keys follow the binds, and go with their setting.
    assert(options.practice_keys == "C save \xC2\xB7 X load \xC2\xB7 Z noclip" && probe.has("C save"));
    settings["binds"]["cpTeleport"] = native::Json::array();
    assert(native::HudPreferences::from(settings).practice_keys == "C save \xC2\xB7 Z noclip");
    settings["practiceShowKeys"] = false;
    assert(native::HudPreferences::from(settings).practice_keys.empty());
    // The map line names the bonus; its own line only shows where the player put it.
    assert(!probe.has("Bonus"));
    settings["hudLayout"]["track"] = {{"x", 50}, {"y", 30}};
    DrawProbe placed_track;
    native::draw_movement_widgets(
            placed_track,
            [](const char *, float x, float y) { return std::array{x, y}; },
            native::HudPreferences::from(settings),
            movement,
            extras,
            run,
            1600,
            900,
            false,
            0
    );
    assert(placed_track.has("Bonus"));
    for (const char *style : {"classic", "detailed", "minimal"}) {
        options.trainer.style = style;
        DrawProbe trainer;
        {
            NoAllocations no_allocations;
            native::draw_trainer(
                    trainer,
                    500,
                    200,
                    {.percent = 105, .hint = native::StrafeHint::strafe_more},
                    options.trainer,
                    true,
                    options.palette
            );
        }
        assert(trainer.rects >= 4 && trainer.has("105%") && trainer.has("turn more"));
    }
    options.trainer.style = "bar";
    DrawProbe bar_trainer;
    {
        NoAllocations no_allocations;
        native::draw_trainer(bar_trainer, 500, 200, {.percent = 80, .gain = 1}, options.trainer, true, options.palette);
    }
    assert(bar_trainer.rects >= 4 && bar_trainer.has("—") && bar_trainer.has("turn more"));
    options.trainer.style = "classic";
    native::FirstJumpTracker first;
    run.jumps = 1;
    run.in_start = 1;
    assert(first.feed(true, run, 20, false) == 0);
    assert(!first.feed(true, run, 21, false));
    options.trainer_sound = true;
    options.trainer_enabled = true;
    assert(native::trainer_jump_sound(options, 105) == 1.5);
    assert(native::trainer_jump_sound(options, 180) == .75);
    assert(!native::trainer_jump_sound(options, std::nullopt));
    native::AutoRestart restart;
    run.status = 1;
    run.seconds = 10;
    assert(!restart.check(1, run, 10, false));
    run.seconds = 10.01;
    assert(!restart.check(1, run, 10, true));
    assert(restart.check(1, run, 10, false));
    assert(!restart.check(1, run, 10, false));
    assert(restart.check(2, run, 10, false));
    assert(!restart.check(3, run, std::nullopt, false));
}
}  // namespace

// Filled pixels of a crosshair, relative to its middle.
std::set<std::pair<int, int>> crosshair_pixels(const native::CrosshairShape &shape, bool outline) {
    std::set<std::pair<int, int>> pixels;
    for (const auto &run : shape.runs()) {
        if (run.outline != outline) continue;
        for (int x = run.x; x < run.x + run.width; ++x)
            assert(pixels.emplace(x, run.y).second);
    }
    return pixels;
}

// A restart rewinds the tick: Ctrl, pressed once late in the last attempt, must not stay lit into the new one.
void test_key_flash_stops_at_restart() {
    constexpr unsigned flash_ticks = 11;
    constexpr size_t duck_slot = 4;
    native::KeyFlash flash;
    flash.advance(6000);
    flash.flash(duck_slot, flash_ticks);
    assert(flash.lit(duck_slot));
    flash.advance(6010);
    assert(flash.lit(duck_slot));
    flash.advance(6011);
    assert(!flash.lit(duck_slot));
    flash.advance(6000);
    flash.flash(duck_slot, flash_ticks);
    flash.advance(0);
    assert(!flash.lit(duck_slot));
}

void test_prespeed_clock() {
    constexpr double tick_interval = .01;
    BhRunState run{};
    run.last_tick = 500;
    assert(native::hud_clock_seconds(run, tick_interval) == 0);
    // Bhopping in the start zone: the clock counts from the run's first tick.
    run.pending_start = 498;
    run.in_start = 1;
    assert(std::abs(native::hud_clock_seconds(run, tick_interval) - .02) < 1e-9);
    run.pending_start = 500;
    assert(native::hud_clock_seconds(run, tick_interval) == 0);
    // Out of the zone the timer's own clock takes over.
    run.status = 1;
    run.pending_start = 0;
    run.start_tick = 498;
    run.seconds = .03;
    assert(native::hud_clock_seconds(run, tick_interval) == .03);
    run.status = 2;
    run.seconds = 12.345;
    assert(native::hud_clock_seconds(run, tick_interval) == 12.345);
}

void test_crosshair_pixels() {
    native::CrosshairShape shape;
    // Even thickness: the arms mirror around the line between the two middle pixels; gap and size are exact.
    shape.build("cross", 6, 4, 2, true, 1);
    auto fill = crosshair_pixels(shape, false);
    assert(fill.size() == 4 * 6 * 2);
    for (const auto &[x, y] : fill)
        assert(fill.contains({-1 - x, y}) && fill.contains({x, -1 - y}));
    assert(fill.contains({-5, 0}) && !fill.contains({-4, 0}) && fill.contains({4, 0}) && fill.contains({9, -1}));
    const auto outline = crosshair_pixels(shape, true);
    for (const auto &pixel : outline)
        assert(!fill.contains(pixel));
    assert(outline.contains({-11, 0}) && outline.contains({10, 0}) && outline.contains({-5, -2}));
    // Odd thickness centres on one pixel; fractional settings round to whole pixels.
    shape.build("cross", 5.6f, 3.4f, 2.6f, false, 1);
    fill = crosshair_pixels(shape, false);
    assert(fill.size() == 4 * 6 * 3 && crosshair_pixels(shape, true).empty());
    for (const auto &[x, y] : fill)
        assert(fill.contains({-x, y}) && fill.contains({x, -y}));
    // CSS pixels times the display scale, as on the website.
    shape.build("cross", 6, 4, 2, false, 2);
    assert(crosshair_pixels(shape, false).size() == 4 * 12 * 4);
    // The website's dot is a circle 1.6 times the thickness wide; T has no top arm.
    shape.build("dot", 6, 4, 5, false, 1);
    fill = crosshair_pixels(shape, false);
    assert(fill.contains({-4, 0}) && fill.contains({3, 0}) && !fill.contains({4, 0}) && !fill.contains({3, 3}));
    shape.build("t", 6, 4, 2, false, 1);
    for (const auto &[x, y] : crosshair_pixels(shape, false))
        assert(y >= -1);
    // Circle: the ring's outer edge is size + gap from the middle, with a centre dot.
    shape.build("circle", 6, 4, 2, false, 1);
    fill = crosshair_pixels(shape, false);
    assert(fill.contains({9, 0}) && !fill.contains({10, 0}) && !fill.contains({7, 0}) && fill.contains({0, 0}));
    // Windows' borderless window is one row taller; the middle stays on the same pixel.
    assert(native::CrosshairShape::centre_px(1441) == native::CrosshairShape::centre_px(1440));
}

// Layout codes made by the website's encodeLayout (hud/layout.ts): its Classic layout, and one with a moved timer,
// the FPS counter on and a minimal keys overlay.
constexpr const char *web_classic_code =
        "bhl1.C4cAAPXEMocAAPdoMocC0PdULYcAAPPkK4cAAPmOMocAAPiUMgcAAPq6MoQAAAR-MgQDUgR-KAYAlv7UMgQAAP2oMoAAeACgMoL"
        "_iACgMgAAeAHCMoYAePgwMoj_dP8kMgEAAAiYOQf9EvXEMgQAAPrsKwQAAPvwKwQAAPjGMoMAeP2oMoQAAAFAMgQAAP2oMgcC0PXELYY"
        "AeP7UMgL_iAGQMgFkB____5qjsg";
constexpr const char *web_custom_code =
        "bhl1.C4cAAPXEMoEE0gH0RocC0PdULYcAAPPkK4cAAPmOMocAAPiUMgcAAPq6MoQAAAR-MgQDUgR-KAYAlv7UMgQAAP2oMoAAeACgMoL"
        "_iACgMoAAeAHCMoYAePgwMoj_dP8kMgEAAAiYOQf9EvXEMgQAAPrsKwQAAPvwKwQAAPjGMoMAeP2oMoQAAAFAMgQAAP2oMgcC0PXELYY"
        "AeP7UMgL_iAGQMgI8Bf-2PZqjsg";
// The same custom layout from before the world record was an element (version 10).
constexpr const char *web_version_10_code =
        "bhl1.CocAAPXEMoEE0gH0RocC0PdULYcAAPPkK4cAAPmOMocAAPiUMgcAAPq6MoQAAAR-MgQDUgR-KAYAlv7UMgQAAP2oMoAAeACgMoL"
        "_iACgMoAAeAHCMoYAePgwMoj_dP8kMgEAAAiYOQf9EvXEMgQAAPrsKwQAAPvwKwQAAPjGMoMAeP2oMoQAAAFAMgQAAP2oMgcC0PXELYY"
        "AeP7UMgI8Bf-2PZqjsg";
// The same custom layout from before the voice list was an element (version 9).
constexpr const char *web_version_9_code =
        "bhl1.CYcAAPXEMoEE0gH0RocC0PdULYcAAPPkK4cAAPmOMocAAPiUMgcAAPq6MoQAAAR-MgQDUgR-KAYAlv7UMgQAAP2oMoAAeACgMoL"
        "_iACgMoAAeAHCMoYAePgwMoj_dP8kMgEAAAiYOQf9EvXEMgQAAPrsKwQAAPvwKwQAAPjGMoMAeP2oMoQAAAFAMgQAAP2oMgcC0PXELQI"
        "8Bf-2PZqjsg";
// A code from before the JHUD and Speed vs ghost (the same custom layout, version 8).
constexpr const char *web_version_8_code =
        "bhl1.CIcAAPXEMoEE0gH0RocC0PdULYcAAPPkK4cAAPmOMocAAPiUMgcAAPq6MoQAAAR-MgQDUgR-KAYAlv7UMgQAAP2oMoAAeACgMoL_"
        "iACgMoAAeAHCMoYAePgwMoj_dP8kMgEAAAiYOQf9EvXEMgQAAPrsKwQAAPvwKwQAAPjGMoMAeP2oMoQAAAFAMgI8Bf-2PZqjsg";

// A layout saved before the JHUD and Speed vs ghost has them off, in their default places, and still makes a code.
void test_new_elements_in_old_layouts() {
    const auto file = std::filesystem::temp_directory_path() / "bunnyhop-hud-old-layout.json";
    auto layout = native::default_settings().at("hudLayoutWeb");
    layout.erase("jhud");
    layout.erase("ghostSpeed");
    layout.erase("voice");
    layout.erase("wr");
    native::save_settings(file, {{"hudLayoutWeb", layout}});
    const auto settings = native::load_settings(file);
    std::filesystem::remove(file);
    assert(settings.at("hudLayoutWeb") == native::default_settings().at("hudLayoutWeb"));
    assert(native::encode_hud_layout(settings) == web_classic_code);
    const auto preferences = native::HudPreferences::from(settings);
    assert(!preferences.layout[native::hud_index("jhud")]->visible);
    assert(!preferences.layout[native::hud_index("ghostSpeed")]->visible);
    assert(preferences.jhud == native::JhudPrefs{});
}

// The JHUD and Speed vs ghost keep their switches through a preset, as on the website.
void test_presets_keep_personal_elements() {
    auto settings = native::default_settings();
    settings["hudLayoutWeb"]["jhud"]["on"] = true;
    for (const auto id : native::hud_preset_ids) {
        const auto moved = native::patch_settings(settings, native::hud_preset(id, settings), false);
        assert(moved.at("hudLayoutWeb").at("jhud").at("on") == true);
        assert(moved.at("hudLayoutWeb").at("ghostSpeed").at("on") == false);
        assert(moved.at("hudLayoutWeb").at("wr").at("on") == false);
        assert(native::hud_layout_is_preset(moved, id));
    }
}

void test_jhud_chat_switch() {
    auto settings = native::default_settings();
    settings =
            native::patch_settings(settings, native::movement_stat_patch(settings, {{"stat", "jhud"}, {"on", true}}));
    assert(settings.at("hudLayoutWeb").at("jhud").at("on") == true);
    settings =
            native::patch_settings(settings, native::movement_stat_patch(settings, {{"stat", "jhud"}, {"on", false}}));
    assert(settings.at("hudLayoutWeb").at("jhud").at("on") == false);
}

// !ssj 80: chat lines only for jumps with 80% gain or more, as the website's ssjPassesGain. !ssj 0 is every jump.
void test_ssj_gain_filter() {
    auto settings = native::default_settings();
    assert(native::HudPreferences::from(settings).ssj_min_gain == 0);
    settings = native::patch_settings(settings, native::ssj_chat_patch({{"on", true}, {"minGain", 80}}));
    const auto prefs = native::HudPreferences::from(settings);
    assert(prefs.ssj_chat && prefs.ssj_min_gain == 80);
    settings = native::patch_settings(settings, native::ssj_chat_patch({{"on", false}}));
    assert(!native::HudPreferences::from(settings).ssj_chat && settings.at("hudSsjMinGain") == 80);
    for (const auto &bad :
         {native::Json{{"on", true}, {"minGain", 101}},
          native::Json{{"on", true}, {"minGain", 12.5}},
          native::Json{{"minGain", 50}}}) {
        bool refused = false;
        try {
            native::patch_settings(settings, native::ssj_chat_patch(bad));
        } catch (const std::exception &) {
            refused = true;
        }
        assert(refused);
    }
    assert(native::ssj_passes_gain(12.5f, 0) && native::ssj_passes_gain(std::nullopt, 0));
    assert(native::ssj_passes_gain(80.f, 80) && !native::ssj_passes_gain(79.99f, 80));
    assert(!native::ssj_passes_gain(std::nullopt, 80) && native::ssj_passes_gain(91.2f, 90));
}

void test_layout_codes() {
    const auto defaults = native::default_settings();
    assert(native::encode_hud_layout(defaults) == web_classic_code);
    // The website's Classic code leaves every element at the native HUD's own place.
    const auto classic = native::decode_hud_layout(web_classic_code);
    assert(classic);
    const auto imported = native::patch_settings(defaults, *classic, false);
    for (const auto &place : native::HudPreferences::from(imported).layout)
        assert(!place || !place->placed);
    const auto custom = native::decode_hud_layout(std::string("  ") + web_custom_code + "\n");
    assert(custom);
    const auto &timer = custom->at("hudLayoutWeb").at("timer");
    assert(timer.at("a") == 1 && std::abs(timer.at("x").get<double>() - .1234) < 1e-9 && timer.at("s") == 1.4);
    assert(custom->at("hudLayoutWeb").at("fps").at("on") == true && custom->at("keysStyle") == "minimal");
    assert(custom->at("hudKeysRowsActions") == false && custom->at("hudKeysPressed") == "#ffb63d");
    const auto settings = native::patch_settings(defaults, *custom, false);
    assert(native::encode_hud_layout(settings) == web_custom_code);
    const auto older = native::decode_hud_layout(web_version_8_code);
    assert(older && older->at("hudLayoutWeb").at("timer") == custom->at("hudLayoutWeb").at("timer"));
    assert(older->at("hudLayoutWeb").at("jhud") == defaults.at("hudLayoutWeb").at("jhud"));
    assert(older->at("hudLayoutWeb").at("ghostSpeed") == defaults.at("hudLayoutWeb").at("ghostSpeed"));
    const auto version_10 = native::decode_hud_layout(web_version_10_code);
    assert(version_10 && version_10->at("hudLayoutWeb") == custom->at("hudLayoutWeb"));
    const auto version_9 = native::decode_hud_layout(web_version_9_code);
    assert(version_9 && version_9->at("hudLayoutWeb").at("timer") == custom->at("hudLayoutWeb").at("timer"));
    assert(version_9->at("hudLayoutWeb").at("voice") == defaults.at("hudLayoutWeb").at("voice"));
    assert(!native::decode_hud_layout("bhl1.???") && !native::decode_hud_layout("bhl2.CIcA"));
    assert(!native::decode_hud_layout("bhl1.CA"));
}

void test_layout_editor_math() {
    // A box in the bottom centre cell anchors to the screen's bottom centre, and HudPlace::rect puts it back.
    const native::HudRect box{900, 900, 120, 30};
    const auto place = native::hud_place_from_box(box, 1920, 1080, true, 1.25);
    assert(place.at("a") == 7 && place.at("s") == 1.25);
    const native::HudPlace stored{true, true, 7, place.at("x").get<float>(), place.at("y").get<float>(), 1, true};
    const auto back = stored.rect(1920, 1080, 120, 30);
    assert(std::abs(back.x - box.x) < .2f && std::abs(back.y - box.y) < .2f);
    // Snapping: the centre line within 8 px, otherwise the anchor-side edge to the grid.
    const auto centred = native::snap_box({893, 500, 120, 30}, 1920, 1080, 8, 8);
    assert(centred.vertical_guide && std::abs(centred.box.x - 900) < 1e-3f);
    const auto gridded = native::snap_box({13, 21, 50, 20}, 1920, 1080, 8, 8);
    assert(!gridded.vertical_guide && gridded.box.x == 16 && gridded.box.y == 24);
    // Each preset is a valid settings patch, and Classic is the built-in layout.
    for (const auto id : native::hud_preset_ids) {
        const auto settings = native::patch_settings(native::default_settings(), native::hud_preset(id), false);
        assert(native::hud_layout_is_preset(settings, id));
    }
    assert(native::hud_layout_is_preset(native::default_settings(), "classic"));
    for (const bool enabled : {false, true}) {
        auto settings = native::patch_settings(native::default_settings(), {{"strafeTrainer", enabled}});
        for (const auto id : native::hud_preset_ids) {
            settings = native::patch_settings(settings, native::hud_preset(id, settings), false);
            assert(settings.at("hudLayoutWeb").at("strafeTrainer").at("on") == enabled);
            assert(settings.at("strafeTrainer") == enabled);
            assert(native::HudPreferences::from(settings).trainer_enabled == enabled);
            assert(native::hud_layout_is_preset(settings, id));
        }
    }
    std::set<std::string_view> ids;
    for (const auto &element : native::hud_editor_elements)
        assert(ids.insert(element.id).second && native::hud_index(element.id) != 0);
}

// Every piece of the layout editor reaches every edge and corner: a box dropped flush against the screen's edges (where
// the editor's keep-on-screen rule stops it) is stored as a place that draws exactly there. The Practice label too,
// at the bottom of the screen below the keys: native has no rule that moves a placed label above the crosshair.
void test_every_piece_reaches_every_edge() {
    constexpr float width = 1920, height = 1080, pad = 2, tolerance = .5f;
    const auto defaults = native::default_hud_layout_web();
    for (const auto &element : native::hud_editor_elements) {
        const auto size = native::hud_element_size(element.id);
        for (int row = 0; row < 3; ++row) {
            for (int column = 0; column < 3; ++column) {
                const float x = pad + float(column) / 2 * (width - 2 * pad - size[0]);
                const float y = pad + float(row) / 2 * (height - 2 * pad - size[1]);
                const auto box = native::keep_on_screen({x, y, size[0], size[1]}, width, height, pad);
                assert(box.x == x && box.y == y);
                const auto entry = native::hud_place_from_box(box, width, height, true, 1);
                auto place = native::web_hud_place(entry, defaults, element.id);
                place.placed = true;
                const auto shown = place.rect(width, height, size[0], size[1]);
                assert(std::abs(shown.x - box.x) < tolerance && std::abs(shown.y - box.y) < tolerance);
            }
        }
    }
    // Dragged past an edge, a box stops flush against it.
    const auto pushed = native::keep_on_screen({-300, 2000, 190, 18}, width, height, pad);
    assert(pushed.x == pad && pushed.y == height - pad - 18);
    // The Practice label stored at the bottom centre shows there, at any HUD scale.
    const auto practice_size = native::hud_element_size("practice");
    const native::HudRect bottom{
            (width - practice_size[0]) / 2, height - pad - practice_size[1], practice_size[0], practice_size[1]
    };
    const auto entry = native::hud_place_from_box(bottom, width, height, true, 1);
    const auto place = native::web_hud_place(entry, defaults, "practice");
    assert(place.placed);
    for (const float hud_scale : {.5f, 1.f, 1.75f}) {
        const auto shown = place.rect(width / hud_scale, height / hud_scale, practice_size[0], practice_size[1]);
        assert(shown.y * hud_scale > height * .9f);
    }
}

int main() {
    test_web_settings_schema();
    test_defaults_and_saved_settings();
    test_new_elements_in_old_layouts();
    test_presets_keep_personal_elements();
    test_jhud_chat_switch();
    test_ssj_gain_filter();
    test_layouts_and_options();
    test_scoreboard_and_names();
    test_scoreboard_tiers();
    test_pride_flags();
    test_peak_marks();
    test_glyph_sheet();
    test_merged_menu_contracts();
    test_tags_and_race_picker();
    test_ghost_progress();
    test_earned_rows();
    test_result_card_rows();
    test_results_toasts_and_room_widgets();
    test_movement_widgets_and_restart();
    test_prespeed_clock();
    test_key_flash_stops_at_restart();
    test_crosshair_pixels();
    test_layout_codes();
    test_every_piece_reaches_every_edge();
    test_layout_editor_math();
    std::cout << "HUD: 8 scenario groups, all layout IDs, three trainer styles, defaults and saved settings\n";
    using native::parse_hud_theme;

    // Nothing set: the default HUD.
    const auto empty = parse_hud_theme(nlohmann::json::object());
    assert(!empty.text && !empty.gain && empty.elements.empty());
    assert(parse_hud_theme(nullptr).elements.empty());

    const auto theme = parse_hud_theme({
            {"colors",
             {{"text", {1, 1, 1, 1}},
              {"accent", {0.5, 0.8, 1, 1}},
              {"gain", {0, 0.5, 1, 1}},
              {"loss", "red"},
              {"sync", {1, 2, 0, 1}}}},
            {"elements",
             {{"speed", {{"color", {1, 0.4, 0.8, 1}}, {"opacity", 0.5}}},
              {"keys", {{"opacity", 3}}},
              {"chat", {{"opacity", 0.1}}},
              {"timer", "bold"}}},
    });
    assert(theme.text && (*theme.text)[0] == 1);
    assert(theme.accent && (*theme.accent)[1] == 0.8f);
    // Malformed colours are ignored, not guessed.
    assert(!theme.loss && !theme.sync);

    const auto *speed = theme.element("speed");
    assert(speed && speed->color && speed->opacity == 0.5f);
    const auto *keys = theme.element("keys");
    assert(keys && !keys->color && keys->opacity == 1);
    // Elements the native HUD doesn't draw from this table are dropped.
    assert(theme.element("chat") && theme.element("chat")->opacity == .1f && !theme.element("timer"));

    // Gain applies over the palette; colours that weren't set stay.
    auto palette = native::semantic_palette("off");
    const auto loss = palette.loss;
    theme.apply(palette);
    assert(palette.gain[2] == 1 && palette.loss == loss);
}
