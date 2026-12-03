const p = @import("program.zig");

const FloatCell = extern struct { low: u64, high: u64 };

pub const Snapshot = extern struct {
    int_kind: u32 = 0,
    float_kind: u32 = 0,
    int_count: u32 = 0,
    float_count: u32 = 0,
    int_offset: u32 = 0,
    float_offset: u32 = 0,
    integers: [p.max_stack]u64 = undefined,
    floats: [p.max_stack]FloatCell = undefined,

    pub fn capture(self: *Snapshot, types: p.StackTypes, ints: anytype, floats: anytype) void {
        self.int_kind = @backingInt(types.intKind());
        self.float_kind = @backingInt(types.floatKind());
        self.int_count = @intCast(ints.len);
        self.float_count = @intCast(floats.len);
        self.int_offset = @offsetOf(Snapshot, "integers");
        self.float_offset = @offsetOf(Snapshot, "floats");
        for (ints, self.integers[0..ints.len]) |value, *cell| {
            const Bits = @Int(.unsigned, @bitSizeOf(@TypeOf(value)));
            cell.* = @as(Bits, @bitCast(value));
        }
        for (floats, self.floats[0..floats.len]) |value, *cell| {
            const Bits = @Int(.unsigned, @bitSizeOf(@TypeOf(value)));
            const bits: u128 = @as(Bits, @bitCast(value));
            cell.* = .{ .low = @truncate(bits), .high = @truncate(bits >> 64) };
        }
    }
};
