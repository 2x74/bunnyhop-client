#include "world_cells.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <cstdio>
#include <random>

namespace {

constexpr size_t stride = 10;

struct Mesh {
    std::vector<float> vertices;
    std::vector<uint32_t> indices;
    std::vector<BhGroup> groups;

    void vertex(float x, float y, float z) {
        vertices.insert(vertices.end(), {x, y, z});
        vertices.resize(vertices.size() + stride - 3, 0.f);
    }

    // A triangle around (x, y, z), `size` units across, three vertices of its own.
    void triangle(float x, float y, float z, float size) {
        const auto base = uint32_t(vertices.size() / stride);
        vertex(x - size, y - size, z);
        vertex(x + size, y - size, z + size);
        vertex(x, y + size, z - size);
        indices.insert(indices.end(), {base, base + 1, base + 2});
    }

    void group(uint32_t model, uint32_t first_index, uint32_t sky3d) {
        groups.push_back({model, uint32_t(groups.size()), first_index, uint32_t(indices.size()) - first_index, sky3d});
    }
};

// Scattered triangles over a few cells per axis, groups in the mesh's layout: contiguous, each its own material.
Mesh random_mesh(std::mt19937 &random) {
    Mesh mesh;
    std::uniform_real_distribution<float> place(-3000.f, 3000.f), size(1.f, 900.f);
    std::uniform_int_distribution<int> triangles(0, 1500), models(0, 3), chance(0, 4);
    const int group_count = 1 + int(random() % 12);
    for (int group = 0; group < group_count; ++group) {
        const auto first = uint32_t(mesh.indices.size());
        const int count = triangles(random);
        // Spatially coherent stretches, like BSP face order, with jumps between them.
        float x = place(random), y = place(random), z = place(random);
        for (int t = 0; t < count; ++t) {
            if (chance(random) == 0) {
                x = place(random);
                y = place(random);
                z = place(random);
            }
            mesh.triangle(x + place(random) * .05f, y + place(random) * .05f, z, size(random));
        }
        mesh.group(chance(random) == 0 ? uint32_t(models(random)) : 0, first, chance(random) == 0);
    }
    return mesh;
}

native_render::Vec3 corner(const Mesh &mesh, uint32_t index) {
    const size_t at = size_t(mesh.indices[index]) * stride;
    return {mesh.vertices[at], mesh.vertices[at + 1], mesh.vertices[at + 2]};
}

bool inside(const native_render::Bounds &bounds, const native_render::Vec3 &point) {
    for (int k = 0; k < 3; ++k)
        if (point[k] < bounds.lo[k] || point[k] > bounds.hi[k]) return false;
    return true;
}

// Every triangle of a split group is in exactly one run, the runs tile the group in order, the run's cell is the one
// holding the triangle's centroid, and the cell's bounds hold the whole triangle.
void check_split(const Mesh &mesh, const native_render::WorldCells &cells, uint32_t min_triangles) {
    assert(cells.groups().size() == mesh.groups.size());
    std::vector<std::array<int32_t, 4>> keys(cells.cells().size(), {0, 0, 0, -1});
    for (size_t group = 0; group < mesh.groups.size(); ++group) {
        const auto &g = mesh.groups[group];
        const bool expect_split = !g.model && g.index_count / 3 >= min_triangles;
        assert(cells.split(group) == expect_split);
        if (!expect_split) continue;
        const auto &runs = cells.groups()[group];
        uint32_t next = g.first_index;
        for (uint32_t run = runs.first_run; run < runs.first_run + runs.run_count; ++run) {
            const auto &r = cells.runs()[run];
            assert(r.first_index == next);
            assert(r.index_count > 0 && r.index_count % 3 == 0);
            assert(r.cell < cells.cells().size());
            assert(cells.cells()[r.cell].sky3d == bool(g.sky3d));
            if (run > runs.first_run) assert(cells.runs()[run - 1].cell != r.cell);
            for (uint32_t at = r.first_index; at < r.first_index + r.index_count; at += 3) {
                std::array<int32_t, 4> key{0, 0, 0, int32_t(g.sky3d)};
                for (int k = 0; k < 3; ++k) {
                    const float centroid =
                            (corner(mesh, at)[k] + corner(mesh, at + 1)[k] + corner(mesh, at + 2)[k]) / 3;
                    key[k] = int32_t(std::floor(centroid / native_render::world_cell_size_units));
                }
                if (keys[r.cell][3] < 0) keys[r.cell] = key;
                assert(keys[r.cell] == key);
                for (int c = 0; c < 3; ++c)
                    assert(inside(cells.cells()[r.cell].bounds, corner(mesh, at + c)));
            }
            next = r.first_index + r.index_count;
        }
        assert(next == g.first_index + g.index_count);
    }
    // Distinct cells are distinct places.
    for (size_t a = 0; a < keys.size(); ++a)
        for (size_t b = a + 1; b < keys.size(); ++b)
            assert(keys[a][3] < 0 || keys[a] != keys[b]);
}

native::Matrix random_view(std::mt19937 &random) {
    std::uniform_real_distribution<float> place(-3000.f, 3000.f), yaw(-180.f, 180.f), pitch(-89.f, 89.f);
    const float eye[3] = {place(random), place(random), place(random)};
    return native::camera_matrix(eye, yaw(random), pitch(random), 16.f / 9.f);
}

// screen_rect's rule in double precision: hidden when all eight corners are outside one clip plane. Nothing when a
// corner sits too close to a plane for float rounding to agree.
std::optional<bool> corners_visible(const native_render::Bounds &bounds, const native::Matrix &vp) {
    constexpr double tie = 1e-3;
    bool ambiguous = false;
    for (int axis = 0; axis < 3; ++axis)
        for (const double sign : {1., -1.}) {
            double farthest = -1e300;
            for (unsigned corner = 0; corner < 8; ++corner) {
                const double p[3] = {
                        corner & 1 ? bounds.hi[0] : bounds.lo[0],
                        corner & 2 ? bounds.hi[1] : bounds.lo[1],
                        corner & 4 ? bounds.hi[2] : bounds.lo[2]
                };
                double q[4];
                for (int r = 0; r < 4; ++r)
                    q[r] = vp[r] * p[0] + vp[4 + r] * p[1] + vp[8 + r] * p[2] + vp[12 + r];
                farthest = std::max(farthest, q[3] + sign * q[axis]);
            }
            const double scale = 1 + std::abs(farthest);
            if (farthest < -tie * scale) return false;
            if (farthest < tie * scale) ambiguous = true;
        }
    if (ambiguous) return std::nullopt;
    return true;
}

// The ranges drawn for a group are exactly its triangles in visible cells, in index order (plus the off-screen
// triangles inside a merged gap), and cover the whole group when every cell is visible.
void check_ranges(
        const Mesh &mesh, native_render::WorldCells &cells, std::mt19937 &random, size_t &shown, size_t &hidden
) {
    native_render::DrawRanges ranges;
    for (int view = 0; view < 8; ++view) {
        const auto vp = random_view(random);
        std::optional<float> clip;
        if (view % 2) clip = float(int(random() % 4000) - 2000);
        cells.classify(vp, clip);
        for (size_t cell = 0; cell < cells.cells().size(); ++cell) {
            const auto &bounds = cells.cells()[cell].bounds;
            const auto expected = corners_visible(bounds, vp);
            if (clip && bounds.hi[2] < *clip)
                assert(!cells.visible(cell));
            else if (expected)
                assert(cells.visible(cell) == *expected);
            shown += cells.visible(cell);
            hidden += !cells.visible(cell);
        }
        for (size_t group = 0; group < mesh.groups.size(); ++group) {
            if (!cells.split(group)) continue;
            ranges.clear();
            const size_t added = cells.append_visible(group, ranges);
            assert(added == ranges.size());
            std::vector<bool> drawn(mesh.indices.size(), false);
            uint32_t last_end = 0;
            for (size_t range = 0; range < ranges.size(); ++range) {
                const auto first = uint32_t(reinterpret_cast<uintptr_t>(ranges.offsets[range]) / sizeof(uint32_t));
                assert(ranges.counts[range] > 0);
                assert(range == 0 || first > last_end + native_render::world_cell_merge_gap_indices);
                for (uint32_t at = first; at < first + uint32_t(ranges.counts[range]); ++at)
                    drawn[at] = true;
                last_end = first + uint32_t(ranges.counts[range]);
            }
            const auto &runs = cells.groups()[group];
            for (uint32_t run = runs.first_run; run < runs.first_run + runs.run_count; ++run) {
                const auto &r = cells.runs()[run];
                for (uint32_t at = r.first_index; at < r.first_index + r.index_count; ++at)
                    if (cells.visible(r.cell))
                        assert(drawn[at]);
                    else if (!native_render::world_cell_merge_gap_indices)
                        assert(!drawn[at]);
            }
        }
    }
    for (size_t cell = 0; cell < cells.cells().size(); ++cell)
        assert(cells.cells()[cell].bounds.lo[0] <= cells.cells()[cell].bounds.hi[0]);
}

void check_all_visible(const Mesh &mesh, native_render::WorldCells &cells) {
    native::Matrix everything{};
    // w = 10 everywhere and x = y = z = 0: every corner sits inside the clip volume.
    everything[15] = 10;
    cells.classify(everything, std::nullopt);
    native_render::DrawRanges ranges;
    for (size_t group = 0; group < mesh.groups.size(); ++group) {
        if (!cells.split(group)) continue;
        ranges.clear();
        assert(cells.append_visible(group, ranges) == 1);
        assert(ranges.offsets[0] == reinterpret_cast<const void *>(uintptr_t(mesh.groups[group].first_index) * 4));
        assert(uint32_t(ranges.counts[0]) == mesh.groups[group].index_count);
    }
}

void check_hand_made() {
    Mesh mesh;
    // Group 0: cells A, A, B, A (two runs in A), then group 1 starts in A again: its run must not join group 0's.
    mesh.triangle(100, 100, 100, 10);
    mesh.triangle(200, 100, 100, 10);
    mesh.triangle(1500, 100, 100, 10);
    mesh.triangle(300, 100, 100, 10);
    mesh.group(0, 0, 0);
    mesh.triangle(400, 100, 100, 10);
    mesh.group(0, 12, 0);
    // The same place in the 3D skybox set is a different cell; brush entity 2 is never split.
    mesh.triangle(400, 100, 100, 10);
    mesh.group(0, 15, 1);
    mesh.triangle(400, 100, 100, 10);
    mesh.group(2, 18, 0);
    native_render::WorldCells cells;
    cells.build(mesh.vertices, stride, mesh.indices, mesh.groups, 1);
    check_split(mesh, cells, 1);
    assert(cells.cells().size() == 3);
    assert(cells.runs().size() == 5);
    assert(cells.groups()[0].run_count == 3 && cells.groups()[1].run_count == 1 && cells.groups()[2].run_count == 1);
    assert(!cells.split(3));
    assert(cells.runs()[0].index_count == 6 && cells.runs()[1].cell == 1 && cells.runs()[2].cell == 0);
    assert(cells.runs()[3].first_index == 12 && cells.runs()[3].cell == 0);
    assert(cells.runs()[4].cell == 2);
    // Too small to split at the default size.
    cells.build(mesh.vertices, stride, mesh.indices, mesh.groups);
    for (size_t group = 0; group < mesh.groups.size(); ++group)
        assert(!cells.split(group));
}

}  // namespace

int main() {
    check_hand_made();
    std::mt19937 random(2026);
    size_t total_cells = 0, total_runs = 0, shown = 0, hidden = 0;
    for (int trial = 0; trial < 60; ++trial) {
        const auto mesh = random_mesh(random);
        const uint32_t min_triangles = trial % 3 ? native_render::world_cell_min_triangles : 1;
        native_render::WorldCells cells;
        cells.build(mesh.vertices, stride, mesh.indices, mesh.groups, min_triangles);
        check_split(mesh, cells, min_triangles);
        check_all_visible(mesh, cells);
        check_ranges(mesh, cells, random, shown, hidden);
        total_cells += cells.cells().size();
        total_runs += cells.runs().size();
    }
    assert(total_cells > 100 && total_runs > total_cells);
    assert(shown > 100 && hidden > 100);
    std::printf(
            "world cells: 60 meshes, %zu cells, %zu runs; %zu cells shown, %zu hidden\n",
            total_cells,
            total_runs,
            shown,
            hidden
    );
}
