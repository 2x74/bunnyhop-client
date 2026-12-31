#pragma once
#include "audio_cue_mix.hpp"
#include <array>
#include <string_view>

namespace native {
// What a set plays for a cue it has no file for: another cue of that set at a level and pitch.
struct SoundStandIn {
    std::string id;
    float gain = 1;
    double rate = 1;
};

// The two switches (Settings -> Audio): jumps and landings, and the rest (menus, the start, splits, finishes, records).
enum class SoundPart { moves = 0, rest = 1 };

inline SoundPart sound_part(std::string_view id) {
    return id == "jump" || id == "land_soft" || id == "land_hard" ? SoundPart::moves : SoundPart::rest;
}

// The game's New and Old sounds, as the website's audio/catalog.ts lists them. The Old set is the shipped bank itself;
// the New one brings its own files and levels for some cues. Everything else is the same in both.
class SoundSets {
public:
    SoundSets() = default;

    // audio.json's "mixNew" and "standIns". Without them both sets sound the same.
    explicit SoundSets(const nlohmann::json &manifest) : new_mix_(manifest.value("mixNew", nlohmann::json::object())) {
        const auto stand_ins = manifest.value("standIns", nlohmann::json::object());
        read_stand_ins(stand_ins.value("new", nlohmann::json::object()), stand_ins_[new_set]);
        read_stand_ins(stand_ins.value("old", nlohmann::json::object()), stand_ins_[old_set]);
    }

    void use_old(SoundPart part, bool old) { sets_[size_t(part)] = old ? old_set : new_set; }

    bool old(SoundPart part) const { return sets_[size_t(part)] == old_set; }

    bool old(std::string_view id) const { return old(sound_part(id)); }

    const SoundStandIn *stand_in(const std::string &id) const {
        const auto &set = stand_ins_[sets_[size_t(sound_part(id))]];
        const auto found = set.find(id);
        return found == set.end() ? nullptr : &found->second;
    }

    // Level and voice rules of a cue in the set in use; `shipped` holds everything the New set doesn't change.
    const CueMix &mix(const std::string &id, const CueMixTable &shipped) const {
        return !old(id) && new_mix_.has(id) ? new_mix_.find(id) : shipped.find(id);
    }

private:
    static constexpr size_t new_set = 0;
    static constexpr size_t old_set = 1;
    using StandIns = std::unordered_map<std::string, SoundStandIn>;

    CueMixTable new_mix_;
    std::array<StandIns, 2> stand_ins_;
    // By SoundPart: jumps and landings are Old until a player picks New.
    std::array<size_t, 2> sets_ = {old_set, new_set};

    static void read_stand_ins(const nlohmann::json &entries, StandIns &out) {
        for (const auto &[id, entry] : entries.items())
            out[id] = {entry.at("id").get<std::string>(), entry.value("gain", 1.f), entry.value("rate", 1.)};
    }
};
}  // namespace native
