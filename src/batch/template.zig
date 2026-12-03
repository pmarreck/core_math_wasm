const std = @import("std");
const p = @import("program.zig");
const flow = @import("flow.zig");
const wide_float = @import("wide-float.zig");
const text_stack = @import("text-stack.zig");
const Access = @import("registers.zig").Access;

const magic = "CMB\x02";
const header_len = 8;
const instruction_len = 9;
const wide_extra = 8;
const Opcode = enum(u8) { word = 0, int = 1, float = 2, param = 3, repeat = 4, end = 5, control = 6, short = 7, wide = 8, register = 9 };
const limits_len = 4;
const signed32_flag: u8 = 0x80;
pub const max_len = header_len + p.max_params + p.max_instructions * (instruction_len + wide_extra) + limits_len;

pub fn encode(program: *const p.Program, buffer: *[max_len]u8) usize {
    @memcpy(buffer[0..magic.len], magic);
    std.mem.writeInt(u16, buffer[4..6], program.count, .little);
    buffer[6] = program.arity | if (program.types.signed32) signed32_flag else @as(u8, 0);
    buffer[7] = @truncate(@as(u16, @bitCast(program.types)));
    for (buffer[header_len..][0..program.arity], program.kinds[0..program.arity]) |*dest, kind| {
        dest.* = @backingInt(kind);
    }
    var offset: usize = header_len + @as(usize, program.arity);
    for (program.instructions[0..program.count], 0..) |instruction, index| {
        const opcode, const bits = switch (instruction) {
            .word => |value| .{ Opcode.word, @as(u64, @backingInt(value)) },
            .int => |value| .{ Opcode.int, @as(u64, @bitCast(value)) },
            .float => |value| .{ Opcode.float, @as(u64, @bitCast(value)) },
            .short => |bits| .{ Opcode.short, @as(u64, bits) },
            .wide => |bits| .{ Opcode.wide, bits },
            .param => |value| .{ Opcode.param, @as(u64, value) },
            .register => |value| .{ Opcode.register, @as(u64, @as(u6, @bitCast(value))) },
            .control => |operation| switch (operation.word) {
                .times => .{ Opcode.repeat, @as(u64, 0) },
                .end => .{ Opcode.end, @as(u64, 0) },
                else => .{ Opcode.control, @as(u64, @backingInt(operation.word)) },
            },
        };
        buffer[offset] = @backingInt(opcode);
        std.mem.writeInt(u64, buffer[offset + 1 ..][0..8], bits, .little);
        offset += instruction_len;
        if (opcode == .wide) {
            std.mem.writeInt(u64, buffer[offset..][0..wide_extra], program.literal_high[index], .little);
            offset += wide_extra;
        }
    }
    if (program.types.custom_limits) {
        for (program.limits) |limit| {
            std.mem.writeInt(u16, buffer[offset..][0..2], limit, .little);
            offset += 2;
        }
    }
    return offset;
}

pub fn decode(program: *p.Program, input: []const u8) p.Status {
    if (input.len < header_len or !std.mem.eql(u8, input[0..magic.len], magic)) {
        return .invalid_template;
    }
    const types: p.StackTypes = @bitCast(@as(u16, input[7]) | (@as(u16, input[6] & signed32_flag) << 1));
    if (!types.valid()) return .invalid_template;
    if (!types.supported()) return .unsupported_stack_type;
    var bytes = input;
    var limits = text_stack.default_limits;
    if (types.custom_limits) {
        if (input.len < header_len + limits_len) return .invalid_template;
        bytes = input[0 .. input.len - limits_len];
        const encoded = input[bytes.len..][0..limits_len];
        limits = .{ std.mem.readInt(u16, encoded[0..2], .little), std.mem.readInt(u16, encoded[2..4], .little) };
        for (limits) |limit| if (limit > text_stack.capacity) return .invalid_template;
    }
    const count = std.mem.readInt(u16, bytes[4..6], .little);
    const arity = bytes[6] & ~signed32_flag;
    const first = header_len + @as(usize, arity);
    if (count == 0 or count > p.max_instructions or arity > p.max_params or
        bytes.len < first + @as(usize, count) * instruction_len) return .invalid_template;

    for (bytes[header_len..first], program.kinds[0..arity]) |kind, *dest| {
        dest.* = std.enums.fromInt(p.Kind, kind) orelse return .invalid_template;
        if (!types.allows(dest.*)) return .invalid_template;
    }
    var linker: flow.Linker = .{};
    var offset = first;
    for (program.instructions[0..count], 0..) |*instruction, index| {
        if (bytes.len - offset < instruction_len) return .invalid_template;
        const bits = std.mem.readInt(u64, bytes[offset + 1 ..][0..8], .little);
        const opcode = bytes[offset];
        offset += instruction_len;
        instruction.* = switch (opcode) {
            @backingInt(Opcode.word) => .{ .word = std.enums.fromInt(p.Word, bits) orelse return .invalid_template },
            @backingInt(Opcode.register) => .{ .register = Access.decode(bits) orelse return .invalid_template },
            @backingInt(Opcode.int) => blk: {
                const value: i64 = @bitCast(bits);
                if (!types.containsInt(value)) return .invalid_template;
                break :blk .{ .int = value };
            },
            @backingInt(Opcode.float) => blk: {
                const value: f64 = @bitCast(bits);
                if (!types.containsFloat(value)) return .invalid_template;
                break :blk .{ .float = value };
            },
            @backingInt(Opcode.short) => blk: {
                if (types.precision.short() == null) return .invalid_template;
                break :blk .{ .short = std.math.cast(u16, bits) orelse return .invalid_template };
            },
            @backingInt(Opcode.wide) => blk: {
                const format = types.precision.wide() orelse return .invalid_template;
                if (bytes.len - offset < wide_extra) return .invalid_template;
                const high = std.mem.readInt(u64, bytes[offset..][0..wide_extra], .little);
                if (!wide_float.canonical(format, wide_float.combine(bits, high))) return .invalid_template;
                program.literal_high[index] = high;
                offset += wide_extra;
                break :blk .{ .wide = bits };
            },
            @backingInt(Opcode.param) => blk: {
                if (bits >= arity) return .invalid_template;
                break :blk .{ .param = @intCast(bits) };
            },
            // Rebuild all jump targets from the validated block structure.
            @backingInt(Opcode.repeat), @backingInt(Opcode.end), @backingInt(Opcode.control) => blk: {
                const word: flow.Word = switch (opcode) {
                    @backingInt(Opcode.repeat) => if (bits == 0) .times else return .invalid_template,
                    @backingInt(Opcode.end) => if (bits == 0) .end else return .invalid_template,
                    else => word: {
                        const word = std.enums.fromInt(flow.Word, bits) orelse return .invalid_template;
                        if (word == .times or word == .end) return .invalid_template;
                        break :word word;
                    },
                };
                const operation = linker.link(&program.instructions, @intCast(index), word) catch return .invalid_template;
                break :blk .{ .control = operation };
            },
            else => return .invalid_template,
        };
    }
    if (offset != bytes.len or linker.depth != 0) return .invalid_template;
    if (!@import("options").c_rounding and types.c_rounding != .nearest_even) return .unsupported_rounding;
    program.count = count;
    program.arity = arity;
    program.types = types;
    program.limits = limits;
    return .ok;
}
