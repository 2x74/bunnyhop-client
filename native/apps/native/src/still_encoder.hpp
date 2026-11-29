#pragma once
#include "backbuffer_png.hpp"
#include "base64.hpp"
#include <array>
#include <condition_variable>
#include <cstdint>
#include <mutex>
#include <optional>
#include <string>
#include <system_error>
#include <thread>
#include <utility>

namespace native {

// Encodes the pause/home menu's still backdrop and the personal-best screenshot on a worker thread, so opening the
// menu or finishing a PB doesn't stall the frame on the box filter, zlib and base64. The pixels are read on the main
// thread, which owns the GL context, and moved in. Results are taken on the main thread. Each purpose keeps only its
// newest request: submitting again or cancelling drops an older one that is still waiting or encoding.
class StillEncoder {
public:
    enum class Purpose { backdrop, screenshot };

    struct Still {
        // The map (backdrop) or replay id (screenshot) the frame was read for.
        std::string tag;
        std::string png;
        // "data:image/png;base64,..." for the menu; backdrops only.
        std::string data_uri;
        // Set when encoding failed; png and data_uri are then empty.
        std::string error;
    };

    StillEncoder() = default;
    StillEncoder(const StillEncoder &) = delete;
    StillEncoder &operator=(const StillEncoder &) = delete;

    ~StillEncoder() {
        {
            std::lock_guard lock(mutex_);
            stop_ = true;
        }
        changed_.notify_one();
        if (worker_.joinable()) worker_.join();
    }

    void submit(Purpose purpose, BackbufferPixels pixels, std::string tag) {
        std::lock_guard lock(mutex_);
        auto &slot = slot_for(purpose);
        ++slot.generation;
        slot.pending = Job{slot.generation, std::move(pixels), std::move(tag)};
        slot.ready.reset();
        if (!worker_.joinable() && !start_worker()) {
            // No thread to be had: encode here, as before the worker existed.
            Job job = std::move(*slot.pending);
            slot.pending.reset();
            slot.ready = encode(purpose, std::move(job.pixels), std::move(job.tag));
            return;
        }
        changed_.notify_one();
    }

    void cancel(Purpose purpose) {
        std::lock_guard lock(mutex_);
        auto &slot = slot_for(purpose);
        ++slot.generation;
        slot.pending.reset();
        slot.ready.reset();
    }

    std::optional<Still> take(Purpose purpose) {
        std::lock_guard lock(mutex_);
        return std::exchange(slot_for(purpose).ready, std::nullopt);
    }

    // A request is waiting, encoding or finished but not yet taken.
    bool waiting(Purpose purpose) const {
        std::lock_guard lock(mutex_);
        const auto &slot = slots_[size_t(purpose)];
        return slot.pending || slot.encoding || slot.ready;
    }

private:
    struct Job {
        uint64_t generation = 0;
        BackbufferPixels pixels;
        std::string tag;
    };

    struct Slot {
        uint64_t generation = 0;
        std::optional<Job> pending;
        bool encoding = false;
        std::optional<Still> ready;
    };

    mutable std::mutex mutex_;
    std::condition_variable changed_;
    std::array<Slot, 2> slots_;
    bool stop_ = false;
    std::thread worker_;

    Slot &slot_for(Purpose purpose) { return slots_[size_t(purpose)]; }

    Slot *next_pending() {
        for (auto &slot : slots_) {
            if (slot.pending) return &slot;
        }
        return nullptr;
    }

    void run() {
        std::unique_lock lock(mutex_);
        for (;;) {
            changed_.wait(lock, [this] { return stop_ || next_pending(); });
            if (stop_) return;
            Slot &slot = *next_pending();
            const auto purpose = Purpose(&slot - slots_.data());
            Job job = std::move(*slot.pending);
            slot.pending.reset();
            slot.encoding = true;
            lock.unlock();
            Still still = encode(purpose, std::move(job.pixels), std::move(job.tag));
            lock.lock();
            slot.encoding = false;
            if (!stop_ && job.generation == slot.generation) slot.ready = std::move(still);
        }
    }

    bool start_worker() noexcept {
        try {
            worker_ = std::thread(&StillEncoder::run, this);
            return true;
        } catch (const std::system_error &) {
            return false;
        }
    }

    // No exception may leave the worker thread.
    static Still encode(Purpose purpose, BackbufferPixels pixels, std::string tag) noexcept {
        Still still;
        try {
            still.tag = std::move(tag);
            still.png = encode_backbuffer_png(pixels.rgb, pixels.width, pixels.height);
            if (purpose == Purpose::backdrop) still.data_uri = "data:image/png;base64," + base64(still.png);
        } catch (const std::exception &error) {
            still.png.clear();
            still.data_uri.clear();
            still.error = error.what();
        } catch (...) {
            still.png.clear();
            still.data_uri.clear();
            still.error = "Still encoding failed";
        }
        return still;
    }
};

}  // namespace native
