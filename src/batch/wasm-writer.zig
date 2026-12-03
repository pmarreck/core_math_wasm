const std = @import("std");
const p = @import("program.zig");
const wasm = std.wasm;

pub fn valueType(kind: p.Kind) wasm.Valtype {
    return switch (kind) {
        .int => .i64,
        .u32, .i32 => .i32,
        .float => .f64,
        .f32 => .f32,
        else => unreachable,
    };
}

pub const Writer = struct {
    buffer: []u8,
    len: usize = 0,

    pub fn byte(self: *Writer, value: u8) void {
        self.buffer[self.len] = value;
        self.len += 1;
    }

    pub fn put(self: *Writer, bytes: []const u8) void {
        @memcpy(self.buffer[self.len..][0..bytes.len], bytes);
        self.len += bytes.len;
    }

    pub fn op(self: *Writer, code: wasm.Opcode) void {
        self.byte(@backingInt(code));
    }

    pub fn uint(self: *Writer, value: usize) void {
        var n = value;
        while (n >= 128) : (n >>= 7) self.byte(@as(u8, @truncate(n)) | 0x80);
        self.byte(@intCast(n));
    }

    pub fn sized(self: *Writer) usize {
        const start = self.len;
        self.put(&.{ 0, 0, 0, 0, 0 });
        return start;
    }

    pub fn finish(self: *Writer, start: usize) void {
        std.leb.writeUnsignedFixed(5, self.buffer[start..][0..5], @intCast(self.len - start - 5));
    }

    pub fn section(self: *Writer, tag: wasm.Section) usize {
        self.byte(@backingInt(tag));
        return self.sized();
    }

    pub fn name(self: *Writer, value: []const u8) void {
        self.uint(value.len);
        self.put(value);
    }

    pub fn reference(self: *Writer, operation: wasm.Opcode, index: usize) void {
        self.op(operation);
        self.uint(index);
    }

    pub fn kind(self: *Writer, value: p.Kind) void {
        self.byte(@backingInt(valueType(value)));
    }

    pub fn i32Constant(self: *Writer, value: i32) void {
        var encoded: [5]u8 = undefined;
        std.leb.writeSignedFixed(5, &encoded, value);
        self.op(.i32_const);
        self.put(&encoded);
    }

    pub fn f64Constant(self: *Writer, value: f64) void {
        var encoded: [8]u8 = undefined;
        std.mem.writeInt(u64, &encoded, @bitCast(value), .little);
        self.op(.f64_const);
        self.put(&encoded);
    }

    pub fn emptyBlock(self: *Writer, opcode: wasm.Opcode) void {
        self.op(opcode);
        self.byte(0x40);
    }
};
