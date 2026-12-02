const std = @import("std");
const Status = @import("program.zig").Status;

pub const capacity = 4096;
pub const Destination = enum(u1) { stdout, stderr };

pub const Output = struct {
    bytes: [2][capacity]u8 = undefined,
    used: [2]u16 = @splat(0),
    // Each stdout byte is tagged with the number of numeric results already
    // emitted, so a CLI can interleave the two without changing their ABIs.
    stdout_positions: [capacity]u32 = undefined,
    destination: Destination = .stdout,

    pub fn reset(self: *Output) void {
        self.used = @splat(0);
        self.destination = .stdout;
    }

    pub noinline fn echo(self: *Output, comptime Int: type, stack: []const Int, depth: *usize, work: *u32, result_count: usize) Status {
        if (depth.* == 0) return .underflow;
        const length = stack[depth.* - 1];
        if (length < 0) return .echo_length;
        if (length >= depth.*) return .underflow;
        const size: usize = @intCast(length);
        if (size > work.*) return .work_limit;
        work.* -= @intCast(size);
        const end = depth.* - 1;
        const stack_start = end - size;
        const channel = @backingInt(self.destination);
        const start = self.used[channel];
        if (size > capacity - start) return .echo_limit;
        const dest = self.bytes[channel][start..][0..size];
        for (dest, 0..) |*byte, i| {
            byte.* = std.math.cast(u8, stack[end - 1 - i]) orelse return .echo_byte;
        }
        if (self.destination == .stdout) {
            @memset(self.stdout_positions[start..][0..size], @intCast(result_count));
        }
        self.used[channel] += @intCast(size);
        depth.* = stack_start;
        return .ok;
    }
};
