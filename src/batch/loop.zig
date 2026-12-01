const std = @import("std");
const p = @import("program.zig");

pub fn Loop(comptime Int: type) type {
    return struct {
        remaining: u32 = p.max_repeats,
        index: Int = 0,
        limit: Int = 0,

        pub fn again(self: *@This()) bool {
            self.remaining -= 1;
            return self.remaining != 0;
        }

        pub fn advance(self: *@This(), step: Int) bool {
            const distance = self.limit -% self.index;
            const crossed = if (Int == u32)
                distance != 0 and step >= distance
            else blk: {
                // Bias the limit to the signed boundary to detect a crossing.
                const biased = (self.index -% self.limit) ^ std.math.minInt(Int);
                break :blk @addWithOverflow(biased, step)[1] != 0;
            };
            self.index +%= step;
            return crossed;
        }
    };
}
