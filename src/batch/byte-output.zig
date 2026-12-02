const std = @import("std");
const p = @import("program.zig");
const text = @import("text-stack.zig");

pub const max_string_bytes = (p.max_stack - 1) * 4;
pub const Destination = enum(u1) { stdout, stderr };

pub const Output = struct {
    bytes: [2][text.capacity]u8 = undefined,
    used: [2]u16 = @splat(0),
    // Each stdout byte is tagged with the numeric output length at emission.
    stdout_positions: [text.capacity]u32 = undefined,
    destination: Destination = .stdout,
    mode: text.Mode = .utf8,
    // batch_run sets both limits before the VM starts. A nonzero static
    // initializer here would serialize the entire output storage into Wasm.
    limits: [2]u16 = undefined,

    pub fn reset(self: *Output) void {
        self.used = @splat(0);
        self.destination = .stdout;
    }

    pub fn append(self: *Output, bytes: []const u8, work: *u32, result_count: usize) p.Status {
        if (bytes.len > work.*) return .work_limit;
        const channel = @backingInt(self.destination);
        const start = self.used[channel];
        if (bytes.len > self.limits[channel] - start) return .echo_limit;
        @memcpy(self.bytes[channel][start..][0..bytes.len], bytes);
        if (self.destination == .stdout) {
            @memset(self.stdout_positions[start..][0..bytes.len], @intCast(result_count));
        }
        self.used[channel] += @intCast(bytes.len);
        work.* -= @intCast(bytes.len);
        return .ok;
    }

    pub noinline fn echo(self: *Output, comptime Int: type, stack: []const Int, depth: *usize, work: *u32, result_count: usize) p.Status {
        var scratch: [max_string_bytes]u8 = undefined;
        const value = text.read(Int, stack[0..depth.*], self.mode, self.mode, &scratch) catch |err| return readStatus(err);
        const status = self.append(value.bytes, work, result_count);
        if (status == .ok) depth.* = value.start;
        return status;
    }
};

pub fn readStatus(err: text.ReadError) p.Status {
    return switch (err) {
        error.Underflow => .underflow,
        error.Length => .echo_length,
        error.Byte => .echo_byte,
        error.Scalar => .invalid_string,
    };
}
