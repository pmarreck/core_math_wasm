const arithmetic = @import("scalar-arithmetic.zig");
const options = @import("options");

comptime {
    arithmetic.exportFunctions(@field(arithmetic.FloatStacks, @tagName(options.arithmetic_float_stacks)));
}

var binary80_result: [2]u64 align(16) = undefined;
var binary128_result: [2]u64 align(16) = undefined;

export fn cm_binary80_buffer() usize {
    return @intFromPtr(&binary80_result);
}

export fn cm_binary128_buffer() usize {
    return @intFromPtr(&binary128_result);
}

export fn cm_sqrt32(value: f32) f32 {
    @setFloatMode(.strict);
    return @sqrt(value);
}

export fn cm_sqrt64(value: f64) f64 {
    @setFloatMode(.strict);
    return @sqrt(value);
}
