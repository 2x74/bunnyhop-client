// The trail shapes (trail_shapes.hpp) against the website's player/trail.ts: the same mark hash, the shape names, and
// how many quads each shape lays on a straight path.
#include "trail_shapes.hpp"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <vector>

namespace {
using native_render::TrailShape;

void test_hash_matches_the_website() {
    // trail.ts hash(n, salt) for (0, 0), (7, 1), (123456, 21), (399, 14).
    assert(std::abs(native_render::trail_hash(0, 0) - .774970364f) < 1e-6f);
    assert(std::abs(native_render::trail_hash(7, 1) - .942073885f) < 1e-6f);
    assert(std::abs(native_render::trail_hash(123456, 21) - .788590266f) < 1e-6f);
    assert(std::abs(native_render::trail_hash(4 * 99 + 3, 14) - .379990984f) < 1e-6f);
}

void test_shape_names() {
    assert(native_render::trail_shape_of("shape-petals") == TrailShape::petals);
    assert(native_render::trail_shape_of("clover") == TrailShape::clover);
    assert(native_render::trail_shape_of("shape-ribbon") == TrailShape::ribbon);
    assert(native_render::trail_shape_of("trail-gold") == TrailShape::ribbon);
}

size_t quads(TrailShape shape, int64_t phase) {
    std::vector<native_render::Vec3> points;
    for (int i = 0; i < 40; i++)
        points.push_back({float(i) * 20, 0, 0});
    const float eye[3] = {400, -600, 200};
    native_render::TrailShapes shapes;
    size_t count = 0;
    shapes.build(shape, points, eye, {{1, 1, 1}, {1, 1, 1}}, 1, 2.5f, phase, [&](const native_render::TrailQuad &) {
        ++count;
    });
    return count;
}

void test_quad_counts() {
    assert(quads(TrailShape::ribbon, 0) == 39);
    assert(quads(TrailShape::comet, 0) == 39);
    assert(quads(TrailShape::twin, 0) == 78);
    // Dashes: three samples in every six, laid by sample number, so they stay put as the window slides.
    assert(quads(TrailShape::dashes, 0) == 21);
    assert(quads(TrailShape::dashes, 3) == 18);
    assert(quads(TrailShape::seeds, 0) > 0 && quads(TrailShape::petals, 0) > 0);
    // Clover: the stem plus four leaves of two quads on every n-th sample.
    assert((quads(TrailShape::clover, 0) - 39) % 8 == 0 && quads(TrailShape::clover, 0) > 39);
}
// The website's Trail.set on the same straight run in Y-up space, with the camera first
// close enough for four stones a sample and then past the single-stone cutoff.
void test_dust(const char *path) {
    std::ifstream stream(path);
    const auto models = nlohmann::json::parse(stream);
    const native_render::TrailDust dust(models.at("designs").at("diamond").at("dust"));
    std::vector<native_render::Vec3> points;
    for (int i = 0; i < 40; ++i)
        points.push_back({float(i) * 20, 0, 0});
    for (float distance : {600.f, 1200.f}) {
        const float eye[3] = {400, -distance, 200};
        native_render::TrailShapes shapes;
        const bool close = distance == 600;
        size_t count = 0;
        auto emit = [&](const native_render::TrailQuad &quad) {
            if (count++ != 39) return;
            const auto &point = quad.corners[0];
            assert(std::abs(point[0] - (close ? 741.609375f : 747.759644f)) < .001f);
            assert(std::abs(point[1] - (close ? .851443f : .494964f)) < .001f);
            assert(std::abs(point[2] - (close ? 3.169639f : 3.322255f)) < .001f);
            assert(std::abs(quad.alpha[0] - (close ? .727314f : 1.f)) < .0001f);
        };
        shapes.build(TrailShape::ribbon, points, eye, {{1, 1, 1}, {1, 1, 1}}, 1, 2.5f, 0, emit, &dust);
        assert(count == (close ? 222 : 84));
    }
}
}  // namespace

int main(int argc, char **argv) {
    if (argc == 2) test_dust(argv[1]);
    test_hash_matches_the_website();
    test_shape_names();
    test_quad_counts();
    std::puts("trail shapes: hash, names and quad counts match the website");
    return 0;
}
