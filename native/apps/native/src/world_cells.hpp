#pragma once
#include "bunnyhop_native.h"
#include "render_math.hpp"
#include <cmath>
#include <cstdint>
#include <optional>
#include <span>
#include <stdexcept>
#include <unordered_map>
#include <vector>

namespace native_render {

// The world's material groups each cover the whole map, so testing a group's bounds against the view keeps nearly
// all of it. Large groups are split here into cells of space: a triangle belongs to the cell holding its centroid, as
// in the website's cull.ts. Unlike cull.ts the index buffer is not re-sorted. A cell is a set of runs of consecutive
// triangles in the mesh's own order, and a pass draws the runs of the cells it can see in that order. What is skipped
// lies wholly outside the view (or below the reflection's clip plane), and what is drawn is drawn in the same order
// as the whole group, so depth ties and blending come out exactly as before.
constexpr float world_cell_size_units = 1024;
// Smaller groups gain little from a split; they are tested whole by their bounds, as before.
constexpr uint32_t world_cell_min_triangles = 512;
// Visible runs this close together draw as one range, the off-screen triangles between them included. Each range
// costs about as much driver time as a draw call; measured on five maps, merging gaps up to 512 triangles kept the
// ranges near the old draw count for 2-8% more triangles than drawing only visible runs.
constexpr uint32_t world_cell_merge_gap_indices = 1536;

// One cell of space, shared by every split group of the same set (main world or 3D skybox). Its bounds hold every
// triangle assigned to it. Room is left for the BSP clusters its triangles touch, so a later visibility test can
// skip a cell no visible cluster reaches.
struct WorldCell {
    Bounds bounds;
    bool sky3d = false;
};

// A stretch of one group's indices whose triangles all belong to `cell`.
struct WorldCellRun {
    uint32_t first_index, index_count, cell;
};

// A group's runs in `WorldCells::runs()`, in index order; no runs means the group is not split.
struct WorldCellGroup {
    uint32_t first_run = 0, run_count = 0;
};

// Index ranges as glMultiDrawElements takes them: counts and byte offsets into a 32-bit index buffer.
struct DrawRanges {
    std::vector<int32_t> counts;
    std::vector<const void *> offsets;

    void clear() {
        counts.clear();
        offsets.clear();
    }

    void reserve(size_t capacity) {
        counts.reserve(capacity);
        offsets.reserve(capacity);
    }

    size_t size() const { return counts.size(); }

    void add(uint32_t first_index, uint32_t index_count) {
        counts.push_back(int32_t(index_count));
        offsets.push_back(reinterpret_cast<const void *>(uintptr_t(first_index) * sizeof(uint32_t)));
    }

    uint32_t end_index(size_t range) const {
        return uint32_t(reinterpret_cast<uintptr_t>(offsets[range]) / sizeof(uint32_t)) + uint32_t(counts[range]);
    }

    void extend_to(size_t range, uint32_t end) {
        const auto first = uint32_t(reinterpret_cast<uintptr_t>(offsets[range]) / sizeof(uint32_t));
        counts[range] = int32_t(end - first);
    }
};

class WorldCells {
public:
    // stride: floats per vertex, position first. Only static world groups (model 0) are split; brush entities move.
    void
    build(std::span<const float> vertices,
          size_t stride,
          std::span<const uint32_t> indices,
          std::span<const BhGroup> groups,
          uint32_t min_triangles = world_cell_min_triangles) {
        cells_.clear();
        runs_.clear();
        groups_.assign(groups.size(), {});
        std::unordered_map<uint64_t, uint32_t> cell_of_key;
        for (size_t group = 0; group < groups.size(); ++group) {
            const auto &g = groups[group];
            if (uint64_t(g.first_index) + g.index_count > indices.size())
                throw std::runtime_error("Native draw range exceeds index buffer");
            if (g.model || g.index_count / 3 < min_triangles) continue;
            groups_[group].first_run = uint32_t(runs_.size());
            const uint32_t end = g.first_index + g.index_count / 3 * 3;
            for (uint32_t at = g.first_index; at < end; at += 3)
                add_triangle(vertices, stride, indices, at, bool(g.sky3d), cell_of_key, groups_[group].first_run);
            groups_[group].run_count = uint32_t(runs_.size()) - groups_[group].first_run;
            // A trailing partial triangle is never drawn, but stays in the last range like the whole-group draw.
            if (groups_[group].run_count) runs_.back().index_count += g.index_count % 3;
        }
        visible_.assign(cells_.size(), 1);
    }

    bool split(size_t group) const { return group < groups_.size() && groups_[group].run_count; }

    // Marks the cells `vp` can see; clip_below: the reflection's plane, which clips away everything under it. A cell
    // is hidden when all its corners are outside one clip plane, the test screen_rect makes, done on the corner
    // farthest inside each plane.
    void classify(const native::Matrix &vp, std::optional<float> clip_below) {
        const auto planes = clip_planes(vp);
        for (size_t cell = 0; cell < cells_.size(); ++cell) {
            const auto &bounds = cells_[cell].bounds;
            bool shown = !(clip_below && bounds.hi[2] < *clip_below);
            for (size_t plane = 0; shown && plane < planes.size(); ++plane)
                shown = farthest_inside(planes[plane], bounds) >= 0;
            visible_[cell] = shown;
        }
    }

    // The six clip planes of `vp` as a·x + b·y + c·z + d, at least 0 inside: -w <= x, y, z <= w.
    static std::array<std::array<float, 4>, 6> clip_planes(const native::Matrix &vp) {
        std::array<std::array<float, 4>, 6> planes;
        for (size_t axis = 0; axis < 3; ++axis)
            for (size_t column = 0; column < 4; ++column) {
                const float w = vp[column * 4 + 3], value = vp[column * 4 + axis];
                planes[axis * 2][column] = w + value;
                planes[axis * 2 + 1][column] = w - value;
            }
        return planes;
    }

    static float farthest_inside(const std::array<float, 4> &plane, const Bounds &bounds) {
        float value = plane[3];
        for (size_t k = 0; k < 3; ++k)
            value += plane[k] * (plane[k] >= 0 ? bounds.hi[k] : bounds.lo[k]);
        return value;
    }

    // Adds the visible ranges of `group` (a split one) to `out`, in index order; returns how many were added.
    size_t append_visible(size_t group, DrawRanges &out) const {
        const size_t before = out.size();
        const auto &runs = groups_[group];
        for (uint32_t run = runs.first_run; run < runs.first_run + runs.run_count; ++run) {
            const auto &r = runs_[run];
            if (!visible_[r.cell]) continue;
            const uint32_t end = r.first_index + r.index_count;
            if (out.size() > before && r.first_index <= out.end_index(out.size() - 1) + world_cell_merge_gap_indices)
                out.extend_to(out.size() - 1, end);
            else
                out.add(r.first_index, r.index_count);
        }
        return out.size() - before;
    }

    std::span<const WorldCell> cells() const { return cells_; }

    std::span<const WorldCellRun> runs() const { return runs_; }

    std::span<const WorldCellGroup> groups() const { return groups_; }

    bool visible(size_t cell) const { return visible_[cell]; }

private:
    std::vector<WorldCell> cells_;
    std::vector<WorldCellRun> runs_;
    std::vector<WorldCellGroup> groups_;
    std::vector<uint8_t> visible_;

    static int32_t cell_coordinate(float centroid) { return int32_t(std::floor(centroid / world_cell_size_units)); }

    static uint64_t cell_key(bool sky3d, int32_t x, int32_t y, int32_t z) {
        constexpr uint64_t mask = (1u << 21) - 1;
        return uint64_t(sky3d) << 63 | (uint64_t(x) & mask) << 42 | (uint64_t(y) & mask) << 21 | (uint64_t(z) & mask);
    }

    void add_triangle(
            std::span<const float> vertices,
            size_t stride,
            std::span<const uint32_t> indices,
            uint32_t at,
            bool sky3d,
            std::unordered_map<uint64_t, uint32_t> &cell_of_key,
            uint32_t group_first_run
    ) {
        Vec3 corners[3];
        for (int c = 0; c < 3; ++c) {
            const size_t vertex = size_t(indices[at + c]) * stride;
            if (vertex + 3 > vertices.size()) throw std::runtime_error("Native index outside the vertex buffer");
            corners[c] = {vertices[vertex], vertices[vertex + 1], vertices[vertex + 2]};
        }
        int32_t coordinate[3];
        for (int k = 0; k < 3; ++k)
            coordinate[k] = cell_coordinate((corners[0][k] + corners[1][k] + corners[2][k]) / 3);
        const auto key = cell_key(sky3d, coordinate[0], coordinate[1], coordinate[2]);
        auto [found, added] = cell_of_key.try_emplace(key, uint32_t(cells_.size()));
        if (added) {
            WorldCell cell;
            cell.bounds.lo.fill(1e30f);
            cell.bounds.hi.fill(-1e30f);
            cell.sky3d = sky3d;
            cells_.push_back(cell);
        }
        const uint32_t cell = found->second;
        auto &bounds = cells_[cell].bounds;
        for (const auto &corner : corners)
            for (int k = 0; k < 3; ++k) {
                bounds.lo[k] = std::min(bounds.lo[k], corner[k]);
                bounds.hi[k] = std::max(bounds.hi[k], corner[k]);
            }
        // Runs never reach across groups, though one group's indices end where the next one's begin.
        if (runs_.size() > group_first_run && runs_.back().cell == cell)
            runs_.back().index_count += 3;
        else
            runs_.push_back({at, 3, cell});
    }
};

}  // namespace native_render
