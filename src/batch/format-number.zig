// The archive is linked explicitly into the freestanding module by the Nix
// build. Only our synthesized numeric conversions reach the C variadic ABI.
extern fn snprintf(buffer: [*]u8, capacity: usize, format: [*:0]const u8, ...) c_int;

pub fn render(value: anytype, conversion: u8, precision: ?usize, alternate: bool, scratch: []u8) error{BufferTooSmall}![]const u8 {
    const wide = @bitSizeOf(@TypeOf(value)) > 64;
    var format: [6:0]u8 = @splat(0);
    var end: usize = 1;
    format[0] = '%';
    if (alternate) {
        format[end] = '#';
        end += 1;
    }
    format[end..][0..2].* = ".*".*;
    end += 2;
    if (wide) {
        format[end] = 'L';
        end += 1;
    }
    format[end] = conversion;
    const digits: c_int = if (precision) |count| @intCast(count) else -1;
    const written = if (wide)
        snprintf(scratch.ptr, scratch.len, &format, digits, @as(c_longdouble, @floatCast(value)))
    else
        snprintf(scratch.ptr, scratch.len, &format, digits, @as(f64, @floatCast(value)));
    if (written < 0 or written >= scratch.len) return error.BufferTooSmall;
    return scratch[0..@intCast(written)];
}
