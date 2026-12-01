const std = @import("std");
const p = @import("program.zig");

const magic = "CMB\x02";
const header_len = 8;
const instruction_len = 9;
const Opcode = enum(u8) { word = 0, int = 1, float = 2, param = 3, repeat = 4, end = 5 };
pub const max_len = header_len + p.max_params + p.max_instructions * instruction_len;

comptime {
    if (max_len > p.max_source) @compileError("template must fit in the source buffer");
}

pub fn encode(program: *const p.Program, buffer: *[p.max_source]u8) usize {
    @memcpy(buffer[0..magic.len], magic);
    std.mem.writeInt(u16, buffer[4..6], program.count, .little);
    buffer[6] = program.arity;
    buffer[7] = 0;
    for (buffer[header_len..][0..program.arity], program.kinds[0..program.arity]) |*dest, kind| {
        dest.* = @backingInt(kind);
    }
    var offset: usize = header_len + @as(usize, program.arity);
    for (program.instructions[0..program.count]) |instruction| {
        const opcode, const bits = switch (instruction) {
            .word => |value| .{ Opcode.word, @as(u64, @backingInt(value)) },
            .int => |value| .{ Opcode.int, @as(u64, @bitCast(value)) },
            .float => |value| .{ Opcode.float, @as(u64, @bitCast(value)) },
            .param => |value| .{ Opcode.param, @as(u64, value) },
            .repeat => .{ Opcode.repeat, @as(u64, 0) },
            .end => .{ Opcode.end, @as(u64, 0) },
        };
        buffer[offset] = @backingInt(opcode);
        std.mem.writeInt(u64, buffer[offset + 1 ..][0..8], bits, .little);
        offset += instruction_len;
    }
    return offset;
}

pub fn decode(program: *p.Program, bytes: []const u8) p.Status {
    if (bytes.len < header_len or !std.mem.eql(u8, bytes[0..magic.len], magic) or bytes[7] != 0) {
        return .invalid_template;
    }
    const count = std.mem.readInt(u16, bytes[4..6], .little);
    const arity = bytes[6];
    const first = header_len + @as(usize, arity);
    if (count == 0 or count > p.max_instructions or arity > p.max_params or
        bytes.len != first + @as(usize, count) * instruction_len) return .invalid_template;

    for (bytes[header_len..first], program.kinds[0..arity]) |kind, *dest| {
        dest.* = switch (kind) {
            @backingInt(p.Kind.int) => .int,
            @backingInt(p.Kind.float) => .float,
            else => return .invalid_template,
        };
    }
    var blocks: [p.max_depth]u16 = undefined;
    var depth: usize = 0;
    for (program.instructions[0..count], 0..) |*instruction, index| {
        const offset = first + index * instruction_len;
        const bits = std.mem.readInt(u64, bytes[offset + 1 ..][0..8], .little);
        instruction.* = switch (bytes[offset]) {
            @backingInt(Opcode.word) => .{ .word = std.enums.fromInt(p.Word, bits) orelse return .invalid_template },
            @backingInt(Opcode.int) => .{ .int = @bitCast(bits) },
            @backingInt(Opcode.float) => blk: {
                const value: f64 = @bitCast(bits);
                if (!std.math.isFinite(value)) return .invalid_template;
                break :blk .{ .float = value };
            },
            @backingInt(Opcode.param) => blk: {
                if (bits >= arity) return .invalid_template;
                break :blk .{ .param = @intCast(bits) };
            },
            // Rebuild all jump targets from the validated block structure.
            @backingInt(Opcode.repeat) => blk: {
                if (bits != 0 or depth == blocks.len) return .invalid_template;
                blocks[depth] = @intCast(index);
                depth += 1;
                break :blk .{ .repeat = undefined };
            },
            @backingInt(Opcode.end) => blk: {
                if (bits != 0 or depth == 0) return .invalid_template;
                depth -= 1;
                const start = blocks[depth];
                program.instructions[start] = .{ .repeat = @intCast(index + 1) };
                break :blk .{ .end = start + 1 };
            },
            else => return .invalid_template,
        };
    }
    if (depth != 0) return .invalid_template;
    program.count = count;
    program.arity = arity;
    return .ok;
}
