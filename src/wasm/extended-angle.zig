// Correct the small-angle rounding decision by comparing the exact argument
// ratio with the midpoint, using lower and upper alternating-series bounds.
export fn cm_round_tiny_atan2_80(y: u64, x: u64, exponent_gap: u32, negative: u32, result: *[2]u64) void {
    const below_one = y < x;
    const gap = exponent_gap + @intFromBool(below_one);
    const numerator: u128 = @as(u128, y) << @intFromBool(below_one);
    const scaled = numerator << 63;
    const truncated: u64 = @intCast(scaled / x);
    const remainder = scaled % x;
    const round_up = roundsAboveMidpoint(numerator, x, gap, remainder) orelse {
        result.* = .{ 0xc000000000000000, 0x7fff };
        return;
    };
    const significand, const carry = @addWithOverflow(truncated, @as(u64, @intFromBool(round_up)));
    const exponent = 16383 - gap + carry;
    result.* = .{
        if (carry != 0) 1 << 63 else significand,
        exponent | (negative << 15),
    };
}

fn roundsAboveMidpoint(numerator: u128, denominator: u64, gap: u32, remainder: u128) ?bool {
    const twice_remainder = remainder << 1;
    // atan(z) < z for positive z. Throughout this range, atan(z) is
    // within half a result ULP of z and only the upper midpoint matters.
    if (twice_remainder <= denominator) return false;

    const n: u768 = numerator;
    const d: u768 = denominator;
    const numerator_square = n * n;
    const square = d * d;
    const cube = numerator_square * n;
    const term_shift: u10 = @intCast(2 * gap - 64);
    const midpoint_distance = (3 * (twice_remainder - d) * square) << term_shift;
    // z - z^3/3 < atan(z) < z - z^3/3 + z^5/5.
    if (midpoint_distance >= cube) return true;
    const missing = cube - midpoint_distance;
    const term_scale: u10 = @intCast(2 * gap);
    const above_cubic = (5 * missing * square) << term_scale;
    const fifth = 3 * cube * numerator_square;
    if (above_cubic >= fifth) return false;
    const below_fifth = (7 * (fifth - above_cubic) * square) << term_scale;
    const seventh = 5 * fifth * numerator_square;
    if (below_fifth >= seventh) return true;
    const above_seventh = (9 * (seventh - below_fifth) * square) << term_scale;
    const ninth = 7 * seventh * numerator_square;
    if (above_seventh >= ninth) return false;
    return null;
}
