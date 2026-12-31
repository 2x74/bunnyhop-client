// The cue table plays every cue with what reading audio.json's "mix" for it at each sound gave: gap, voice limit,
// bus, gain, pitch jitter and layer, and the wind's two gains. An ASSETS argument also checks the shipped table.
#include "audio_cue_mix.hpp"
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <stdexcept>

namespace {
// The per-sound JSON reads the mixer made before the table, with their defaults.
native::CueMix read_from_json(const nlohmann::json &mix, const std::string &id) {
    const auto def = mix.value(id, nlohmann::json::object());
    const std::string bus = def.value("bus", std::string("sfx"));
    native::CueMix cue;
    cue.gap = def.value("gap", 0.);
    cue.max = def.value("max", 48u);
    cue.bus = bus == "ui"         ? native::AudioBus::ui
              : bus == "ambience" ? native::AudioBus::ambience
              : bus == "menus"    ? native::AudioBus::menus
                                  : native::AudioBus::sfx;
    cue.gain = def.value("gain", 1.f);
    cue.jitter = def.value("jitter", 0.f);
    cue.layer = def.value("layer", std::string());
    return cue;
}

void require(bool condition, const std::string &message) {
    if (!condition) throw std::runtime_error(message);
}

void check_cue(const native::CueMixTable &table, const nlohmann::json &mix, const std::string &id) {
    const auto &cue = table.find(id);
    const auto expected = read_from_json(mix, id);
    require(cue.gap == expected.gap, id + ": gap");
    require(cue.max == expected.max, id + ": max");
    require(cue.bus == expected.bus, id + ": bus");
    require(cue.gain == expected.gain, id + ": gain");
    require(cue.jitter == expected.jitter, id + ": jitter");
    require(cue.layer == expected.layer, id + ": layer");
}

size_t check_table(const nlohmann::json &mix) {
    const native::CueMixTable table(mix);
    require(table.size() == mix.size(), "the table lost cues");
    for (const auto &[id, entry] : mix.items())
        check_cue(table, mix, id);
    check_cue(table, mix, "not_a_cue");
    const float wind = mix.value("wind", nlohmann::json::object()).value("gain", .9f);
    const float wind_high = mix.value("wind_high", nlohmann::json::object()).value("gain", .6f);
    require(table.wind_gain() == wind && table.wind_high_gain() == wind_high, "wind gains");
    return table.size();
}

void check_partial_entries() {
    const auto mix = nlohmann::json::parse(R"({
        "click": {"bus": "ui", "gain": 0.4, "gap": 0.03, "max": 2, "jitter": 0.02, "layer": "land"},
        "land": {"bus": "ambience"},
        "odd_bus": {"bus": "radio", "gain": 2},
        "bare": {},
        "wind": {"bus": "ambience"}
    })");
    check_table(mix);
    const native::CueMixTable table(mix);
    require(table.wind_gain() == .9f && table.wind_high_gain() == .6f, "wind defaults");
    require(table.find("click").layer == "land" && table.find("click").bus == native::AudioBus::ui, "click");
    require(table.find("bare").max == 48 && table.find("bare").gain == 1, "defaults");
}
}  // namespace

int main(int argc, char **argv) {
    try {
        check_partial_entries();
        check_table(nlohmann::json::object());
        if (argc > 1) {
            std::ifstream file(std::filesystem::path(argv[1]) / "audio.json");
            if (!file) throw std::runtime_error("audio.json is missing; build presentation assets");
            const auto manifest = nlohmann::json::parse(file);
            const size_t cues = check_table(manifest.value("mix", nlohmann::json::object()));
            std::printf("Shipped mix: %zu cues match their JSON\n", cues);
        }
        std::printf("Cue mix table matches the JSON reads\n");
        return 0;
    } catch (const std::exception &error) {
        std::fprintf(stderr, "%s\n", error.what());
        return 1;
    }
}
