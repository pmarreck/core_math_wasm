extern fn cr_sincos(f64, *f64, *f64) void;

var result: [2]f64 = undefined;

export fn cm_sincos64_buffer() usize {
    return @intFromPtr(&result);
}

pub fn evaluate(angle: f64, sine: *f64, cosine: *f64) void {
    cr_sincos(angle, sine, cosine);
}
