#pragma once
#include "viewmodel_clips.hpp"
#include <algorithm>
#include <atomic>
#include <bit>
#include <cstring>
#include <mutex>

namespace native_vm {

// The exported meshes and poses (export-viewmodels.ts), shared by map renderers, the join worker and menu previews.
//
// Unpacked they are about 300 MB, of which one player sees a few: a knife, a pair of gloves, a bunny. So the bundle is
// compressed in pieces, a mesh array or a pose clip each, and a piece is unpacked when something asks for it. Mesh
// arrays go to the GPU and are not kept; poses are read every frame and stay.
class ModelData : public PoseSource {
public:
    nlohmann::json metadata;

    explicit ModelData(const std::filesystem::path &root) : packed_(root / "viewmodels.bin.z", std::ios::binary) {
        std::ifstream file(root / "viewmodels.json");
        if (!file) throw std::runtime_error("Native asset bundle absent; run native asset compiler");
        file >> metadata;
        if (metadata.at("version") != 4 || metadata.at("stride") != 26)
            throw std::runtime_error("Unsupported native asset format");
        read_pieces(metadata.at("pieces"));
        metadata.erase("pieces");
    }

    // Whether `offset` starts a piece of at least `count` floats.
    bool holds(size_t offset, size_t count) const {
        const auto *piece = find(offset);
        return piece && count <= piece->floats;
    }

    // A copy of the mesh array at `offset`, for an upload or a one-off look at it.
    std::vector<float> mesh(size_t offset) const { return unpack_or_blank(piece_at(offset)); }

    const float *poses(size_t offset) const override {
        const auto &piece = piece_at(offset);
        auto &kept = kept_[size_t(&piece - pieces_.data())];
        if (const auto *ready = kept.ready.load(std::memory_order_acquire)) return ready;
        std::lock_guard lock(kept.mutex);
        if (kept.floats.empty()) kept.floats = unpack_or_blank(piece);
        kept.ready.store(kept.floats.data(), std::memory_order_release);
        return kept.floats.data();
    }

    static std::shared_ptr<const ModelData> load(const std::filesystem::path &root) {
        static std::mutex mutex;
        static std::filesystem::path cached_root;
        static std::weak_ptr<const ModelData> cached;
        std::lock_guard lock(mutex);
        if (root == cached_root)
            if (auto data = cached.lock()) return data;
        auto data = std::make_shared<const ModelData>(root);
        cached_root = root;
        cached = data;
        return data;
    }

private:
    struct Piece {
        size_t offset = 0, floats = 0;
        // Floats in a row when the piece is stored as planes of row differences (unpack_planes), else 0.
        size_t stride = 0;
        size_t packed_offset = 0, packed_bytes = 0;
    };

    struct Kept {
        std::mutex mutex;
        std::atomic<const float *> ready = nullptr;
        std::vector<float> floats;
    };

    void read_pieces(const nlohmann::json &rows) {
        constexpr size_t max_floats = 192 * 1024 * 1024;
        size_t offset = 0, packed_offset = 0;
        for (const auto &row : rows) {
            Piece piece{offset, row.at(0), row.at(1), packed_offset, row.at(2)};
            if (!piece.floats || piece.floats > max_floats || !piece.packed_bytes
                || (piece.stride && piece.floats % piece.stride))
                throw std::runtime_error("Invalid native asset piece");
            offset += piece.floats;
            packed_offset += piece.packed_bytes;
            pieces_.push_back(piece);
        }
        packed_.seekg(0, std::ios::end);
        if (!packed_ || packed_.tellg() != std::streamoff(packed_offset) || offset > max_floats)
            throw std::runtime_error("Truncated native assets");
        kept_ = std::make_unique<Kept[]>(pieces_.size());
    }

    const Piece *find(size_t offset) const {
        const auto at = std::lower_bound(pieces_.begin(), pieces_.end(), offset, [](const Piece &piece, size_t value) {
            return piece.offset < value;
        });
        return at != pieces_.end() && at->offset == offset ? &*at : nullptr;
    }

    const Piece &piece_at(size_t offset) const {
        const auto *piece = find(offset);
        if (!piece) throw std::runtime_error("No native asset piece at this offset");
        return *piece;
    }

    // A piece that can't be read any more (the disk went away while playing) is drawn as nothing instead of ending the
    // session.
    std::vector<float> unpack_or_blank(const Piece &piece) const {
        std::vector<float> floats(piece.floats);
        if (!unpack(piece, floats)) {
            std::cerr << "Native assets: can't read the piece at " << piece.offset << '\n';
            std::fill(floats.begin(), floats.end(), 0.f);
        }
        return floats;
    }

    bool unpack(const Piece &piece, std::vector<float> &out) const {
        std::vector<uint8_t> packed(piece.packed_bytes);
        {
            std::lock_guard lock(file_mutex_);
            packed_.clear();
            packed_.seekg(std::streamoff(piece.packed_offset));
            if (!packed_.read(reinterpret_cast<char *>(packed.data()), std::streamsize(packed.size()))) return false;
        }
        std::vector<uint8_t> planes(piece.stride ? piece.floats * sizeof(float) : 0);
        auto *bytes = piece.stride ? planes.data() : reinterpret_cast<uint8_t *>(out.data());
        uLongf count = uLongf(piece.floats * sizeof(float));
        if (uncompress(bytes, &count, packed.data(), uLong(packed.size())) != Z_OK) return false;
        if (count != piece.floats * sizeof(float)) return false;
        if (piece.stride) unpack_planes(planes, piece.stride, out);
        return true;
    }

    // Undoes packPlanes in export-viewmodels.ts: per column of the rows, the four bytes of each value in a plane of
    // their own, each value the difference from the row above. Neighbouring rows are alike, so it compresses better.
    static void unpack_planes(std::span<const uint8_t> planes, size_t stride, std::vector<float> &out) {
        const size_t rows = out.size() / stride;
        for (size_t column = 0; column < stride; ++column) {
            const uint8_t *low = planes.data() + column * 4 * rows;
            const uint8_t *second = low + rows, *third = second + rows, *high = third + rows;
            uint32_t value = 0;
            for (size_t row = 0; row < rows; ++row) {
                value += uint32_t(low[row]) | uint32_t(second[row]) << 8 | uint32_t(third[row]) << 16
                         | uint32_t(high[row]) << 24;
                std::memcpy(&out[row * stride + column], &value, sizeof value);
            }
        }
    }

    std::vector<Piece> pieces_;
    std::unique_ptr<Kept[]> kept_;
    mutable std::mutex file_mutex_;
    mutable std::ifstream packed_;
};
}  // namespace native_vm
