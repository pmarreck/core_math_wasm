const options = @import("options");

comptime {
    _ = @import("atan2-fallback.zig");
    _ = @import("sincos.zig");
    _ = @import("wasm/small-kernels.zig");
    _ = @import("wasm/wide-kernels.zig");
    _ = @import("wasm/extended-kernels.zig");
}

// These support exports exercise the same compiler-rt FMA lowering used by C.
// The deliberately unfused variant exists only in the negative-control package.
export fn cm_fma32(a: f32, b: f32, c: f32) f32 {
    @setFloatMode(.strict);
    if (options.broken_fma) return a * b + c;
    return @mulAdd(f32, a, b, c);
}

export fn cm_fma64(a: f64, b: f64, c: f64) f64 {
    @setFloatMode(.strict);
    if (options.broken_fma) return a * b + c;
    return @mulAdd(f64, a, b, c);
}
