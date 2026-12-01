extern fn cr_sincos(f64, *f64, *f64) void;
extern fn cr_sincosf(f32, *f32, *f32) void;

var results64: [2]f64 = undefined;
var results32: [2]f32 = undefined;

export fn cm_sincos64_buffer() usize {
    return @intFromPtr(&results64);
}

export fn cm_sincos32_buffer() usize {
    return @intFromPtr(&results32);
}

pub fn evaluate(comptime Float: type, angle: Float, sine: *Float, cosine: *Float) void {
    if (Float == f32) cr_sincosf(angle, sine, cosine) else cr_sincos(angle, sine, cosine);
}
