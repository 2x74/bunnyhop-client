#pragma once
// Practice in Normal → the Segmented board (web attempt.ts submitSegmentedProblem, session.ts finishPractice and
// submitSegmented, !submitseg). A practice teleport that keeps the checkpoint's speed takes the recording back along
// the path the checkpoint was saved on, as a Segmented load does (bh_practice_restore_v2). A practice finish whose
// recording is such actual segments, with nothing else that makes it practice, is offered; the player sends it with
// !submitseg. The bridge writes the same replay with style "segmented" in its header, and the server verifies it like
// any Segmented run.
#include "base64.hpp"
#include "bunnyhop_native.h"
#include "data_location.hpp"
#include "practice.hpp"
#include "run_timing.hpp"
#include <nlohmann/json.hpp>
#include <filesystem>
#include <iostream>
#include <optional>
#include <string>
#include <string_view>

namespace native {

// What a practice finish did, for the Segmented board.
struct SegmentedReasons {
    std::string style;
    bool tutorial = false;
    bool third_person = false, gun = false, local_input = false;
    bool spawn = false, slowed = false, too_long = false;
    // The bridge's answer about the recording (bh_practice_segmented).
    BhPracticeSegmented recording{};
};

// Why a practice finish can't go to the Segmented board, or nothing when it can (web submitSegmentedProblem).
inline std::optional<std::string_view> segmented_problem(const SegmentedReasons &o) {
    if (o.style != "autohop") return "only Normal runs can go to Segmented";
    if (o.tutorial) return "not on this course";
    if (o.third_person) return "third person";
    if (o.gun) return "a gun was used";
    if (o.local_input) return "this run's input can't be submitted";
    if (o.spawn) return "the start point doesn't count";
    if (o.slowed) return "timescale was used";
    if (o.recording.tainted) return "a checkpoint on this run came from an attempt that doesn't count";
    if (o.too_long) return "too long for the leaderboard";
    if (!o.recording.loads) return "no checkpoint was loaded";
    if (!o.recording.ready) return "the replay doesn't play back to the finish";
    return std::nullopt;
}

// Whether a practice attempt in `style` records, so its teleports can follow checkpoint paths: practice mode alone
// (no tool yet) in Normal. TAS also needs its own path for rewind, and never submits to Segmented.
inline bool practice_records(const Practice &practice, const std::string &style) {
    return practice.mode && practice.tool.empty() && (style == "autohop" || style == "tas");
}

// A practice teleport follows the checkpoint's path when it keeps the speed the checkpoint had: Keep speed on, or no
// speed to clear (clearing it would change the run).
inline bool teleport_follows(const Practice::Checkpoint &checkpoint, bool keep_velocity) {
    const auto &v = checkpoint.velocity;
    return keep_velocity || (v[0] == 0 && v[1] == 0 && v[2] == 0);
}

// Where a practice teleport may take the recording along the checkpoint's path: not in a Segmented attempt (its loads
// are Segmented loads), not while spectating (the body on this map isn't the one being played), and only once a
// recording of this map has begun, so the rebuilt replay is filed under it.
struct TeleportFollow {
    bool segmented = false;
    bool spectating = false;
    std::string_view recording_map, map;
};

inline bool
teleport_may_follow(const TeleportFollow &place, const Practice::Checkpoint &checkpoint, bool keep_velocity) {
    if (place.segmented || place.spectating) return false;
    if (place.recording_map.empty() || place.recording_map != place.map) return false;
    return teleport_follows(checkpoint, keep_velocity);
}

// A finished practice attempt that can go to the Segmented board.
struct SegmentedOffer {
    uint64_t generation = 0;
    std::string map, path, bytes;
    uint32_t track = 0;
    double seconds = 0;
    // The local replay archive's summary once it's sent (replay_library.hpp), style "segmented".
    nlohmann::json summary;
    nlohmann::json mouse;
};

class PracticeSegmented {
public:
    static constexpr std::string_view offer_line = "Counts for Segmented: type !submitseg to submit it";
    static constexpr std::string_view nothing_line =
            "Nothing to submit. Finish a practice run that loaded checkpoints, with no noclip after the last load.";
    static constexpr std::string_view sending_line = "Submitting to Segmented";

    PracticeSegmented() = default;
    PracticeSegmented(const PracticeSegmented &) = delete;
    PracticeSegmented &operator=(const PracticeSegmented &) = delete;

    ~PracticeSegmented() { drop(); }

    // A practice finish: any finish replaces the offer, and the recording ends here, as a run's does. When the
    // recording is actual segments and nothing else stands (`reasons`, with the bridge's answer filled in here),
    // writes the Segmented replay to `details.path` and keeps the offer. Returns the end card's line then.
    std::optional<std::string_view> finish(BhContext *core, SegmentedReasons reasons, SegmentedOffer details) {
        drop();
        // A Segmented attempt keeps its recording past a finish: a checkpoint saved there can still continue it.
        if (reasons.style != "segmented" && core && !bh_record_end(core)) return std::nullopt;
        if (!core || !bh_practice_segmented(core, &reasons.recording)) return std::nullopt;
        if (segmented_problem(reasons) || details.path.empty()) return std::nullopt;
        const uint8_t *bytes = nullptr;
        size_t byte_count = 0;
        const auto pending = pending_path(details.path);
        if (!bh_record_write_segmented_bhr_bytes(core, data_location::utf8(pending).c_str(), &bytes, &byte_count)) {
            std::cerr << "Segmented replay: " << bh_last_error(core) << '\n';
            return std::nullopt;
        }
        details.bytes.assign(reinterpret_cast<const char *>(bytes), byte_count);
        offer_ = std::move(details);
        return offer_line;
    }

    // A finish that isn't practice: the last practice finish no longer is the one on the card.
    void replaced() { drop(); }

    // !submitseg: the offer, once. Its replay file takes its place in the replays folder (the caller archives it).
    std::optional<SegmentedOffer> take() {
        if (offer_) {
            std::error_code error;
            std::filesystem::rename(pending_path(offer_->path), data_location::from_utf8(offer_->path), error);
            if (error) std::cerr << "Segmented replay: " << error.message() << '\n';
        }
        return std::exchange(offer_, std::nullopt);
    }

    // At start: offers a closed client never sent. The replays folder lists every .bhr, so an offer waits under
    // another name until it's sent.
    static void remove_unsent(const std::filesystem::path &replays) {
        std::error_code error;
        for (const auto &entry : std::filesystem::directory_iterator(replays, error)) {
            if (entry.path().extension() == pending_extension && !entry.is_symlink()) {
                std::error_code ignored;
                std::filesystem::remove(entry.path(), ignored);
            }
        }
    }

    static std::filesystem::path pending_path(const std::string &path) {
        auto pending = data_location::from_utf8(path);
        pending += pending_extension;
        return pending;
    }

    bool offered() const { return offer_.has_value(); }

    // The run service's event for an offer: a finished run of its own, apart from the attempt on screen
    // (run-service.ts segmentedFinish).
    static nlohmann::json event(const SegmentedOffer &offer, const std::string &build, const std::string &wasm) {
        const auto id = data_location::utf8(data_location::from_utf8(offer.path).filename());
        return {{"type", "segmentedFinish"},
                {"generation", offer.generation},
                {"map", offer.map},
                {"track", offer.track},
                {"style", "segmented"},
                {"build", build},
                {"wasm", wasm},
                {"timeMs", score_ms(offer.seconds)},
                {"timingPolicy", timing_policy},
                {"mouse", offer.mouse},
                {"replayId", id},
                {"replayBase64", base64(offer.bytes)}};
    }

private:
    static constexpr std::string_view pending_extension = ".unsent";

    // An offer never sent leaves no replay behind.
    void drop() {
        if (!offer_) return;
        std::error_code ignored;
        std::filesystem::remove(pending_path(offer_->path), ignored);
        offer_.reset();
    }

    std::optional<SegmentedOffer> offer_;
};

}  // namespace native
