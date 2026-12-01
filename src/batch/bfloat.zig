const std = @import("std");

pub fn toFloat(bits: u16) f64 {
    return toF32(bits);
}

pub fn toF32(bits: u16) f32 {
    return @bitCast(@as(u32, bits) << 16);
}

pub fn fromF32(value: f32) u16 {
    const bits: u32 = @bitCast(value);
    if ((bits & 0x7fffffff) > 0x7f800000) {
        const sign: u16 = @truncate((bits >> 16) & 0x8000);
        return sign | 0x7fc0;
    }
    // Bias the discarded bits so ties retain the even high half.
    return @truncate((bits + 0x7fff + ((bits >> 16) & 1)) >> 16);
}

pub fn fromFloat(value: f64) u16 {
    return narrow(value).nearest();
}

pub fn fromInt(value: anytype) u16 {
    const approximate: f64 = @floatFromInt(value);
    const result = narrow(approximate);
    if (!result.halfway) return result.nearest();
    // For i64 and u32, the midpoint magnitude always fits in a u64.
    return result.resolve(std.math.order(@as(u64, @intCast(@abs(value))), @as(u64, @intFromFloat(@abs(approximate)))));
}

pub fn parseFloat(token: []const u8) error{InvalidCharacter}!u16 {
    const value = try std.fmt.parseFloat(f64, token);
    const result = narrow(value);
    return if (result.halfway) result.resolve(compareDecimalMagnitude(token, @abs(value))) else result.nearest();
}

const Rounding = struct {
    lower: u16,
    halfway: bool = false,
    above_halfway: bool = false,

    fn nearest(self: Rounding) u16 {
        return self.lower + @intFromBool(self.above_halfway or (self.halfway and self.lower & 1 != 0));
    }

    fn resolve(self: Rounding, exact: std.math.Order) u16 {
        return switch (exact) {
            .lt => self.lower,
            .gt => self.lower + 1,
            .eq => self.nearest(),
        };
    }
};

const significand_mask = (@as(u64, 1) << 52) - 1;

fn narrow(value: f64) Rounding {
    const bits: u64 = @bitCast(value);
    const sign: u16 = @as(u16, @truncate(bits >> 48)) & 0x8000;
    const field: u11 = @truncate(bits >> 52);
    const fraction = bits & significand_mask;
    if (field == 0x7ff) return .{ .lower = sign | if (fraction == 0) @as(u16, 0x7f80) else 0x7fc0 };
    const exponent = @as(i16, field) - 1023;
    if (exponent > 127) return .{ .lower = sign | 0x7f80 };
    if (exponent < -134) return .{ .lower = sign };

    const shift: u6 = @intCast(45 + @max(exponent, -126) - exponent);
    const significand = fraction | (@as(u64, 1) << 52);
    const halfway = @as(u64, 1) << (shift - 1);
    const residue = significand & ((halfway << 1) - 1);
    const truncated: u16 = @intCast(significand >> shift);
    const floor = if (exponent < -126) truncated else (@as(u16, @intCast(exponent + 126)) << 7) + truncated;
    return .{ .lower = sign | floor, .halfway = residue == halfway, .above_halfway = residue > halfway };
}

// The caller has limited source literals to 64 bytes. This path runs only
// when the nearest binary64 value is exactly halfway between bf16 values.
// Compare the source decimal with that dyadic rational before breaking a tie.
fn compareDecimalMagnitude(token: []const u8, value: f64) std.math.Order {
    const end = std.mem.indexOfAny(u8, token, "Ee") orelse token.len;
    var decimal_exponent: i32 = if (end == token.len) 0 else std.fmt.parseInt(i32, token[end + 1 ..], 10) catch unreachable;
    var coefficient: u512 = 0;
    var fractional = false;
    for (token[0..end]) |char| switch (char) {
        '+', '-' => {},
        '.' => fractional = true,
        else => {
            coefficient = coefficient * 10 + (char - '0');
            if (fractional) decimal_exponent -= 1;
        },
    };

    const bits: u64 = @bitCast(value);
    const exponent = @as(i32, @as(u11, @truncate(bits >> 52))) - 1075;
    var midpoint: u512 = (bits & significand_mask) | (@as(u64, 1) << 52);
    if (decimal_exponent < 0) {
        for (0..@abs(decimal_exponent)) |_| midpoint *= 5;
    } else {
        for (0..@abs(decimal_exponent)) |_| coefficient *= 5;
    }
    const difference = decimal_exponent - exponent;
    if (difference < 0) midpoint <<= @intCast(-difference) else coefficient <<= @intCast(difference);
    return std.math.order(coefficient, midpoint);
}
