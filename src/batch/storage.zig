const p = @import("program.zig");

pub const ResultCell = extern struct {
    bits: u64,
    kind: u64,
};

pub const Results = struct {
    cells: [p.max_results]ResultCell = undefined,
    count: usize = 0,

    pub fn emit(self: *Results, kind: p.Kind, bits: u64) p.Status {
        if (self.count == self.cells.len) return .result_limit;
        self.cells[self.count] = .{ .kind = @backingInt(kind), .bits = bits };
        self.count += 1;
        return .ok;
    }
};

pub const Matrices = struct {
    buffers: [2][p.max_output]f64 = undefined,
    active: u1 = 0,
    count: usize = 0,

    pub fn output(self: *const Matrices) []const f64 {
        return self.buffers[self.active][0..self.count];
    }

    pub fn range(self: *const Matrices, data: []const f64, offset: i64, len: usize) ?[]const f64 {
        const source = if (offset < 0) self.output() else data;
        // -1 names output element zero; the formula also handles minInt(i64).
        const start: u64 = @intCast(if (offset < 0) -(offset + 1) else offset);
        if (start > source.len or len > source.len - @as(usize, @intCast(start))) return null;
        return source[@intCast(start)..][0..len];
    }
};
