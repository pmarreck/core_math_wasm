pub const Kernel = enum {
    sin,
    cos,
    tan,
    asin,
    acos,
    atan,
    exp,
    expm1,
    log,
    log2,
    log10,
    cbrt,
    tanh,
    atan2,
    atan2pi,
    hypot,
    pow,
    sincos,
    sincos_buffer,
    fround,
    fmod,

    pub fn forRegister(word: @import("word.zig").Word) ?Kernel {
        return switch (word) {
            inline .sin, .cos, .sincos, .tan, .asin, .acos, .atan, .exp, .expm1 => |op| @field(Kernel, @tagName(op)),
            else => null,
        };
    }

    pub fn importName(comptime self: Kernel, narrow: bool) []const u8 {
        return switch (self) {
            .sincos_buffer => if (narrow) "cm_sincos32_buffer" else "cm_sincos64_buffer",
            .fround, .fmod => if (narrow) "cm_" ++ @tagName(self) ++ "32" else "cm_" ++ @tagName(self) ++ "64",
            else => if (narrow) "cr_" ++ @tagName(self) ++ "f" else "cr_" ++ @tagName(self),
        };
    }

    pub fn signature(self: Kernel) u8 {
        return switch (self) {
            .sincos_buffer => 1,
            .sincos => 2,
            .atan2, .atan2pi, .hypot, .pow, .fmod => 4,
            else => 0,
        };
    }
};
