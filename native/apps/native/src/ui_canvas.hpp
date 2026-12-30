#pragma once
#include "renderer.hpp"
#include "ui_sheet.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <vector>

// Everything the game draws over the world, in screen pixels: rounded shapes, hairline borders, gradients, soft
// shadows, rings, pictures and text are one shader and one instanced draw, in the order they were added.
namespace native {

using UiColor = std::array<float, 4>;

struct UiRect {
    float x = 0;
    float y = 0;
    float width = 0;
    float height = 0;

    float right() const { return x + width; }

    float bottom() const { return y + height; }

    UiRect inset(float by) const { return {x + by, y + by, width - 2 * by, height - 2 * by}; }
};

struct UiShape {
    UiRect box;
    UiColor fill{};
    float radius = 0;
    // A line just inside the edge.
    float border = 0;
    UiColor border_color{};
};

// Where drawing is allowed, and how far it fades in from the top and bottom edges (a list that scrolls on).
struct UiClip {
    UiRect box{-1e5f, -1e5f, 2e5f, 2e5f};
    float fade_top = 0;
    float fade_bottom = 0;
};

// How a panel, or a part of one, stands while it moves: scaled about a point, shifted and faded.
struct UiPose {
    float pivot_x = 0;
    float pivot_y = 0;
    float scale = 1;
    float x = 0;
    float y = 0;
    float opacity = 1;
};

enum class UiPicture : uint8_t { marks, avatars };

namespace ui_detail {
enum class Kind : uint8_t { solid, shape, shadow, letter, letter_shadow, marks, avatar, ring };

struct Instance {
    std::array<float, 4> box;
    std::array<float, 4> extra;
    std::array<uint32_t, 4> ink;
    uint32_t edge;
    uint32_t kind;
    std::array<float, 4> clip;
    std::array<float, 2> fade;
};

static_assert(sizeof(Instance) == 80);

inline uint32_t pack(const UiColor &color, float opacity = 1) {
    const auto byte = [](float value) {
        return uint32_t(std::clamp(value, 0.f, 1.f) * 255 + .5f);
    };
    return byte(color[0]) | byte(color[1]) << 8 | byte(color[2]) << 16 | byte(color[3] * opacity) << 24;
}

inline constexpr const char *vertex_shader = R"(#version 330 core
layout(location=0) in vec4 box;
layout(location=1) in vec4 extra;
layout(location=2) in vec4 ink0;
layout(location=3) in vec4 ink1;
layout(location=4) in vec4 ink2;
layout(location=5) in vec4 ink3;
layout(location=6) in vec4 edge;
layout(location=7) in vec4 kind;
layout(location=8) in vec4 clip;
layout(location=9) in vec2 fade;
uniform vec3 viewport;
flat out vec4 part_box;
flat out vec4 part_extra;
flat out vec4 part_edge;
flat out vec4 part_clip;
flat out vec3 part_kind;
out vec4 ink;
out vec2 at;
out vec2 uv;
void main() {
    // The two triangles share the first and third corner.
    int corner = int[4](1, 0, 2, 3)[gl_VertexID];
    vec2 side = vec2(corner == 1 || corner == 2, corner >= 2);
    int shape = int(kind.x + .5);
    if (shape == 0) {
        at = corner == 0 ? box.xy : corner == 1 ? box.zw : corner == 2 ? extra.xy : extra.zw;
        uv = vec2(0);
    } else {
        vec2 reach = shape == 1 || shape == 7 ? vec2(1) : shape == 2 ? vec2(extra.y * 3.) : vec2(0);
        at = mix(box.xy - reach, box.zw + reach, side);
        uv = mix(extra.xy, extra.zw, side);
    }
    ink = corner == 0 ? ink0 : corner == 1 ? ink1 : corner == 2 ? ink2 : ink3;
    part_box = box;
    part_extra = extra;
    part_edge = edge;
    part_clip = clip;
    part_kind = vec3(kind.x, fade);
    gl_Position = vec4(at.x / viewport.x * 2. - 1., 1. - at.y / viewport.y * 2., 0, 1);
})";

// Colours leave the shader premultiplied. Gradients and shadows get half a step of noise, which hides their bands.
inline constexpr const char *fragment_shader = R"(#version 330 core
flat in vec4 part_box;
flat in vec4 part_extra;
flat in vec4 part_edge;
flat in vec4 part_clip;
flat in vec3 part_kind;
in vec4 ink;
in vec2 at;
in vec2 uv;
uniform sampler2D letters;
uniform sampler2D marks;
uniform sampler2D avatars;
out vec4 color;
float rounded(vec2 point, vec2 half_size, float radius) {
    vec2 q = abs(point) - half_size + radius;
    return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - radius;
}
vec2 normal_sum(vec2 x) {
    vec2 s = sign(x), a = abs(x);
    vec2 t = 1. + (.278393 + (.230389 + (.000972 + .078108 * a) * a) * a) * a;
    t *= t;
    return s - s / (t * t);
}
float noise() {
    return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
}
void main() {
    int shape = int(part_kind.x + .5);
    float cover = 1.;
    if (part_clip.x > -9e4) {
        vec2 low = clamp(at - part_clip.xy + .5, 0., 1.), high = clamp(part_clip.zw - at + .5, 0., 1.);
        cover = low.x * low.y * high.x * high.y;
        if (part_kind.y > 0.) cover *= smoothstep(0., part_kind.y, at.y - part_clip.y);
        if (part_kind.z > 0.) cover *= smoothstep(0., part_kind.z, part_clip.w - at.y);
        if (cover <= 0.) discard;
    }
    if (shape == 3) {
        cover *= textureLod(letters, uv, 0.).r;
        color = vec4(ink.rgb, 1.) * (ink.a * cover);
    } else if (shape == 4) {
        cover *= textureLod(letters, uv, 0.).g;
        color = vec4(ink.rgb, 1.) * (ink.a * cover);
    } else if (shape == 0) {
        color = vec4(ink.rgb, 1.) * (ink.a * cover);
    } else if (shape == 1) {
        vec2 half_size = (part_box.zw - part_box.xy) * .5;
        float edge = rounded(at - part_box.xy - half_size, half_size, part_extra.x);
        float inside = clamp(.5 - edge, 0., 1.);
        float within = part_extra.y > 0. ? clamp(.5 - edge - part_extra.y, 0., 1.) : 1.;
        vec4 fill = vec4(ink.rgb, 1.) * ink.a;
        // The line lies on the fill, so a faint one tints the panel instead of cutting a hole in it.
        vec4 line = vec4(part_edge.rgb, 1.) * part_edge.a;
        line += fill * (1. - line.a);
        color = mix(line, fill, within) * (inside * cover);
        color.rgb += noise() / 255. * color.a;
    } else if (shape == 2) {
        // A blurred box, exact apart from its corner radius, which the blur hides.
        vec2 low = normal_sum((at - part_box.xy) / (part_extra.y * 1.41421356));
        vec2 high = normal_sum((at - part_box.zw) / (part_extra.y * 1.41421356));
        vec2 sum = (low - high) * .5;
        float alpha = ink.a * sum.x * sum.y * cover + noise() / 255.;
        color = vec4(ink.rgb, 1.) * max(alpha, 0.);
    } else if (shape == 5) {
        vec4 picture = textureLod(marks, uv, 0.) * ink;
        color = vec4(picture.rgb, 1.) * (picture.a * cover);
    } else if (shape == 6) {
        vec2 half_size = (part_box.zw - part_box.xy) * .5;
        float edge = rounded(at - part_box.xy - half_size, half_size, part_edge.r * 255.);
        vec4 picture = texture(avatars, uv) * ink;
        color = vec4(picture.rgb, 1.) * (picture.a * cover * clamp(.5 - edge, 0., 1.));
    } else {
        // A ring from the top, clockwise: extra is radius, thickness, start and end in turns.
        vec2 from = at - (part_box.xy + part_box.zw) * .5;
        float outside = abs(length(from) - part_extra.x) - part_extra.y * .5;
        float turn = fract(atan(from.x, -from.y) / 6.28318531 - part_extra.z);
        float sweep = part_extra.w - part_extra.z;
        float pixels = 6.28318531 * max(part_extra.x, 1.);
        float ends = sweep >= 1. ? 1. : clamp(min(turn, sweep - turn) * pixels + .5, 0., 1.);
        color = vec4(ink.rgb, 1.) * (ink.a * cover * ends * clamp(.5 - outside, 0., 1.));
    }
})";
}  // namespace ui_detail

class UiCanvas {
public:
    explicit UiCanvas(Gl &gl) : gl_(gl), sheet_(gl) {
        using ui_detail::Instance;
        program_ = link_program(gl, ui_detail::vertex_shader, ui_detail::fragment_shader);
        viewport_location_ = gl.GetUniformLocation(program_, "viewport");
        const std::array<const char *, 3> samplers = {"letters", "marks", "avatars"};
        gl.UseProgram(program_);
        for (size_t i = 0; i < samplers.size(); ++i)
            gl.Uniform1i(gl.GetUniformLocation(program_, samplers[i]), GLint(i));
        gl.GenVertexArrays(1, &vertex_array_);
        gl.BindVertexArray(vertex_array_);
        gl.GenBuffers(1, &buffer_);
        gl.BindBuffer(GL_ARRAY_BUFFER, buffer_);
        const auto floats = [&](GLuint location, GLint count, size_t offset) {
            attribute(location, count, GL_FLOAT, GL_FALSE, offset);
        };
        floats(0, 4, offsetof(Instance, box));
        floats(1, 4, offsetof(Instance, extra));
        for (GLuint corner = 0; corner < 4; ++corner)
            attribute(2 + corner, 4, GL_UNSIGNED_BYTE, GL_TRUE, offsetof(Instance, ink) + corner * sizeof(uint32_t));
        attribute(6, 4, GL_UNSIGNED_BYTE, GL_TRUE, offsetof(Instance, edge));
        attribute(7, 4, GL_UNSIGNED_BYTE, GL_FALSE, offsetof(Instance, kind));
        floats(8, 4, offsetof(Instance, clip));
        floats(9, 2, offsetof(Instance, fade));
        instances_.reserve(16 * 1024);
        clips_.reserve(16);
        poses_.reserve(16);
    }

    ~UiCanvas() {
        gl_.DeleteBuffers(1, &buffer_);
        gl_.DeleteVertexArrays(1, &vertex_array_);
        gl_.DeleteProgram(program_);
    }

    UiCanvas(const UiCanvas &) = delete;
    UiCanvas &operator=(const UiCanvas &) = delete;

    // Starts a picture of this size in pixels.
    void begin(int width, int height) {
        width_ = width;
        height_ = height;
        instances_.clear();
        clips_.clear();
        clip_ = {};
        poses_.clear();
        placed_ = {};
    }

    // Until the matching pop_pose(), everything is drawn in this pose, inside the pose it sits in.
    void push_pose(const UiPose &pose) {
        poses_.push_back(placed_);
        Placement next;
        next.scale = placed_.scale * pose.scale;
        next.x = placed_.x + placed_.scale * (pose.pivot_x * (1 - pose.scale) + pose.x);
        next.y = placed_.y + placed_.scale * (pose.pivot_y * (1 - pose.scale) + pose.y);
        next.opacity = placed_.opacity * std::clamp(pose.opacity, 0.f, 1.f);
        placed_ = next;
    }

    void pop_pose() {
        if (poses_.empty()) return;
        placed_ = poses_.back();
        poses_.pop_back();
    }

    // Until the matching pop_clip(), nothing is drawn outside `box` or outside the clip it sits in.
    void push_clip(const UiRect &box, float fade_top = 0, float fade_bottom = 0) {
        clips_.push_back(clip_);
        const UiRect placed = moved(box);
        const float left = std::max(placed.x, clip_.box.x), top = std::max(placed.y, clip_.box.y);
        const float right = std::min(placed.right(), clip_.box.right());
        const float bottom = std::min(placed.bottom(), clip_.box.bottom());
        clip_ = {{left, top, std::max(0.f, right - left), std::max(0.f, bottom - top)}, fade_top, fade_bottom};
    }

    void pop_clip() {
        if (clips_.empty()) return;
        clip_ = clips_.back();
        clips_.pop_back();
    }

    // Four corners in order round the shape, each with its colour. Its edges fall on whole pixels.
    void solid(const std::array<std::array<float, 2>, 4> &points, const std::array<UiColor, 4> &colors) {
        auto *instance = add(ui_detail::Kind::solid);
        if (!instance) return;
        for (size_t i = 0; i < 2; ++i) {
            const auto first = moved(points[i]), second = moved(points[i + 2]);
            instance->box[i * 2] = first[0];
            instance->box[i * 2 + 1] = first[1];
            instance->extra[i * 2] = second[0];
            instance->extra[i * 2 + 1] = second[1];
        }
        for (size_t i = 0; i < colors.size(); ++i)
            instance->ink[i] = ui_detail::pack(colors[i], placed_.opacity);
    }

    void rect(const UiRect &box, const UiColor &color) {
        if (color[3] <= 0 || hidden(box)) return;
        solid({{{box.x, box.y}, {box.right(), box.y}, {box.right(), box.bottom()}, {box.x, box.bottom()}}},
              {color, color, color, color});
    }

    // Colours for the corners from the top left, clockwise.
    void gradient(const UiRect &box, const std::array<UiColor, 4> &colors, float radius = 0) {
        if (hidden(box)) return;
        auto *instance = add(ui_detail::Kind::shape);
        if (!instance) return;
        set_box(*instance, snapped(box));
        instance->extra = {radius * placed_.scale, 0, 0, 0};
        for (size_t i = 0; i < colors.size(); ++i)
            instance->ink[i] = ui_detail::pack(colors[i], placed_.opacity);
    }

    void shape(const UiShape &shape) {
        if (hidden(shape.box) || (shape.fill[3] <= 0 && (shape.border <= 0 || shape.border_color[3] <= 0))) return;
        auto *instance = add(ui_detail::Kind::shape);
        if (!instance) return;
        const UiRect box = snapped(shape.box);
        set_box(*instance, box);
        const float radius = std::min({shape.radius * placed_.scale, box.width / 2, box.height / 2});
        const float border = shape.border > 0 ? std::max(1.f, std::round(shape.border)) : 0;
        instance->extra = {radius, border, 0, 0};
        instance->ink.fill(ui_detail::pack(shape.fill, placed_.opacity));
        instance->edge = ui_detail::pack(shape.border_color, placed_.opacity);
    }

    // The soft shadow of a box; `blur` is its standard deviation, half of CSS's blur radius.
    void shadow(const UiRect &box, float blur, const UiColor &color) {
        if (color[3] <= 0 || box.width <= 0 || box.height <= 0) return;
        auto *instance = add(ui_detail::Kind::shadow);
        if (!instance) return;
        set_box(*instance, moved(box));
        instance->extra = {0, std::max(blur, .5f), 0, 0};
        instance->ink.fill(ui_detail::pack(color, placed_.opacity));
    }

    // An arc from the top, clockwise; `from` and `to` in turns.
    void ring(float x, float y, float radius, float thickness, float from, float to, const UiColor &color) {
        if (to <= from) return;
        auto *instance = add(ui_detail::Kind::ring);
        if (!instance) return;
        const float reach = radius + thickness;
        set_box(*instance, moved(UiRect{x - reach, y - reach, 2 * reach, 2 * reach}));
        instance->extra = {radius * placed_.scale, thickness * placed_.scale, from, to};
        instance->ink.fill(ui_detail::pack(color, placed_.opacity));
    }

    // Part of a picture sheet; `uv` is {left, top, right, bottom} from 0 to 1.
    void
    picture(UiPicture sheet, const UiRect &box, const std::array<float, 4> &uv, const UiColor &ink, float radius = 0) {
        if (ink[3] <= 0 || hidden(box)) return;
        const bool avatar = sheet == UiPicture::avatars;
        auto *instance = add(avatar ? ui_detail::Kind::avatar : ui_detail::Kind::marks);
        if (!instance) return;
        set_box(*instance, avatar ? snapped(box) : moved(box));
        instance->extra = uv;
        instance->ink.fill(ui_detail::pack(ink, placed_.opacity));
        instance->edge = uint32_t(std::clamp(radius * placed_.scale, 0.f, 255.f) + .5f);
    }

    // A letter whose cell sits at a whole pixel, its colour running from `left` to `right`.
    void letter(const UiCell &cell, float x, float y, const UiColor &left, const UiColor &right) {
        const UiRect box{x + float(cell.left), y + float(cell.top), float(cell.width), float(cell.height)};
        if (!cell.width || hidden(box)) return;
        auto *instance = add(ui_detail::Kind::letter);
        if (!instance) return;
        set_box(*instance, moved(box));
        instance->extra = texels(cell.x, cell.y, cell.width, cell.height);
        const uint32_t start = ui_detail::pack(left, placed_.opacity), end = ui_detail::pack(right, placed_.opacity);
        instance->ink = {start, end, end, start};
    }

    void letter_shadow(const UiCell &cell, float x, float y, const UiColor &color) {
        constexpr int margin = ui_sheet_margin;
        const UiRect box{
                x + float(cell.left - margin),
                y + float(cell.top - margin),
                float(cell.width + 2 * margin),
                float(cell.height + 2 * margin)
        };
        if (!cell.width || hidden(box)) return;
        auto *instance = add(ui_detail::Kind::letter_shadow);
        if (!instance) return;
        set_box(*instance, moved(box));
        instance->extra = texels(cell.x - margin, cell.y - margin, cell.width + 2 * margin, cell.height + 2 * margin);
        instance->ink.fill(ui_detail::pack(color, placed_.opacity));
    }

    UiSheet &letters() { return sheet_; }

    void set_picture(UiPicture sheet, GLuint texture) { pictures_[size_t(sheet)] = texture; }

    size_t instance_count() const { return instances_.size(); }

    // Draws what was added so far and leaves the canvas ready for more.
    void flush() {
        if (instances_.empty()) return;
        gl_.Disable(GL_DEPTH_TEST);
        gl_.DepthMask(GL_FALSE);
        gl_.Disable(GL_CULL_FACE);
        gl_.Enable(GL_BLEND);
        gl_.BlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
        gl_.UseProgram(program_);
        gl_.Uniform3f(viewport_location_, float(width_), float(height_), 0);
        for (size_t i = pictures_.size(); i-- > 0;) {
            gl_.ActiveTexture(GLenum(GL_TEXTURE1 + i));
            gl_.BindTexture(GL_TEXTURE_2D, pictures_[i]);
        }
        gl_.ActiveTexture(GL_TEXTURE0);
        gl_.BindTexture(GL_TEXTURE_2D, sheet_.texture());
        gl_.BindVertexArray(vertex_array_);
        gl_.BindBuffer(GL_ARRAY_BUFFER, buffer_);
        const auto bytes = GLsizeiptr(instances_.size() * sizeof(ui_detail::Instance));
        gl_.BufferData(GL_ARRAY_BUFFER, bytes, instances_.data(), GL_STREAM_DRAW);
        gl_.DrawArraysInstanced(GL_TRIANGLE_STRIP, 0, 4, GLsizei(instances_.size()));
        // The world is drawn with straight alpha.
        gl_.BlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
        gl_.DepthMask(GL_TRUE);
        gl_.Enable(GL_DEPTH_TEST);
        instances_.clear();
    }

private:
    Gl &gl_;
    UiSheet sheet_;
    GLuint program_ = 0;
    GLuint vertex_array_ = 0;
    GLuint buffer_ = 0;
    GLint viewport_location_ = -1;
    std::array<GLuint, 2> pictures_{};
    std::vector<ui_detail::Instance> instances_;
    std::vector<UiClip> clips_;
    UiClip clip_;

    // Where drawing lands: scaled, then shifted.
    struct Placement {
        float scale = 1;
        float x = 0;
        float y = 0;
        float opacity = 1;
    };

    std::vector<Placement> poses_;
    Placement placed_;
    int width_ = 0;
    int height_ = 0;

    void attribute(GLuint location, GLint count, GLenum type, GLboolean normalized, size_t offset) {
        gl_.EnableVertexAttribArray(location);
        gl_.VertexAttribPointer(
                location,
                count,
                type,
                normalized,
                GLsizei(sizeof(ui_detail::Instance)),
                reinterpret_cast<const void *>(offset)
        );
        gl_.VertexAttribDivisor(location, 1);
    }

    ui_detail::Instance *add(ui_detail::Kind kind) {
        if (placed_.opacity <= 0) return nullptr;
        auto &instance = instances_.emplace_back();
        instance.edge = 0;
        instance.kind = uint32_t(kind);
        instance.clip = {clip_.box.x, clip_.box.y, clip_.box.right(), clip_.box.bottom()};
        instance.fade = {clip_.fade_top, clip_.fade_bottom};
        return &instance;
    }

    std::array<float, 2> moved(const std::array<float, 2> &point) const {
        return {point[0] * placed_.scale + placed_.x, point[1] * placed_.scale + placed_.y};
    }

    UiRect moved(const UiRect &box) const {
        return {box.x * placed_.scale + placed_.x,
                box.y * placed_.scale + placed_.y,
                box.width * placed_.scale,
                box.height * placed_.scale};
    }

    // On whole pixels, so hairlines stay one pixel wide; a pose then moves the shape as one with its text.
    UiRect snapped(const UiRect &box) const {
        const float left = std::round(box.x), top = std::round(box.y);
        return moved(
                {left,
                 top,
                 std::max(1.f, std::round(box.right()) - left),
                 std::max(1.f, std::round(box.bottom()) - top)}
        );
    }

    // Wholly outside the clip: a long list only sends the rows that show.
    bool hidden(const UiRect &box) const {
        const UiRect placed = moved(box);
        return placed.right() <= clip_.box.x || placed.x >= clip_.box.right() || placed.bottom() <= clip_.box.y
               || placed.y >= clip_.box.bottom();
    }

    static void set_box(ui_detail::Instance &instance, const UiRect &box) {
        instance.box = {box.x, box.y, box.right(), box.bottom()};
    }

    std::array<float, 4> texels(int x, int y, int width, int height) const {
        const float across = 1.f / float(UiSheet::width_px), down = 1.f / float(sheet_.height());
        return {float(x) * across, float(y) * down, float(x + width) * across, float(y + height) * down};
    }
};

}  // namespace native
