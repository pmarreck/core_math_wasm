const std = @import("std");
const p = @import("program.zig");

const max_length = std.math.maxInt(u5);
const max_peak = std.math.maxInt(u3);
pub const recurrence_cost = 7;
const recurrence_marker: p.Pairing = .{ .peak = 1 };

const Step = enum { load, add, sub, mul, div, dup, emit, barrier };

pub fn laneCount(comptime Float: type) comptime_int {
    return 128 / @bitSizeOf(Float);
}

fn Lanes(comptime Float: type) type {
    return @Vector(laneCount(Float), Float);
}

fn classify(comptime Float: type, program: *const p.Program, instruction: p.Instruction) Step {
    return switch (instruction) {
        .float => .load,
        .param => |index| if (program.kinds[index] == (if (Float == f32) .f32 else .float)) .load else .barrier,
        .word => |op| switch (op) {
            .fadd => .add,
            .fsub => .sub,
            .fmul => .mul,
            .fdiv => .div,
            .fdup => .dup,
            .@"f." => .emit,
            else => .barrier,
        },
        else => .barrier,
    };
}

const Span = struct {
    start: usize,
    length: u5,
    peak: u3,
};

fn compatible(comptime Float: type, program: *const p.Program, a: Span, b: Span) bool {
    if (a.length != b.length) return false;
    for (0..a.length - 1) |i| {
        if (classify(Float, program, program.instructions[a.start + i]) !=
            classify(Float, program, program.instructions[b.start + i])) return false;
    }
    return true;
}

/// Match consecutive, self-contained postfix expressions of the same shape.
/// Each starts with an empty local stack and ends by emitting its only value.
pub fn analyze(comptime Float: type, program: *p.Program) void {
    @memset(program.pairings[0..program.count], .{});
    program.has_pairings = false;
    var first: ?Span = null;
    var grouped: usize = 0;
    var start: usize = 0;
    var depth: usize = 0;
    var peak: usize = 0;
    var arithmetic = false;

    for (program.instructions[0..program.count], 0..) |instruction, index| {
        if (Float == f64 and instruction == .control and instruction.control.word == .times and
            matchesRecurrence(program, index + 1, instruction.control.target))
        {
            program.pairings[index] = recurrence_marker;
            program.has_pairings = true;
        }
        const length = index - start + 1;
        const step = classify(Float, program, instruction);
        if (step == .emit and depth == 1 and arithmetic and length <= max_length) {
            const current: Span = .{ .start = start, .length = @intCast(length), .peak = @intCast(peak) };
            if (first) |prior| {
                if (prior.start + grouped * prior.length == current.start and compatible(Float, program, prior, current)) {
                    grouped += 1;
                    if (grouped == laneCount(Float)) {
                        program.pairings[prior.start] = .{ .length = prior.length, .peak = prior.peak };
                        program.has_pairings = true;
                        first = null;
                    }
                } else {
                    first = current;
                    grouped = 1;
                }
            } else {
                first = current;
                grouped = 1;
            }
        } else {
            if (length < max_length) inspect: {
                switch (step) {
                    .load => depth += 1,
                    .dup => {
                        if (depth < 1) break :inspect;
                        depth += 1;
                    },
                    .add, .sub, .mul, .div => {
                        if (depth < 2) break :inspect;
                        depth -= 1;
                        arithmetic = true;
                    },
                    .emit, .barrier => break :inspect,
                }
                if (depth <= max_peak) {
                    peak = @max(peak, depth);
                    continue;
                }
            }
            first = null;
        }

        start = index + 1;
        depth = 0;
        peak = 0;
        arithmetic = false;
    }
}

fn matchesRecurrence(program: *const p.Program, start: usize, end: usize) bool {
    if (end != start + recurrence_cost) return false;
    const body = program.instructions[start..end];
    const op = classify(f64, program, body[1]);
    return switch (op) {
        .add, .sub, .mul, .div => classify(f64, program, body[0]) == .load and
            classify(f64, program, body[3]) == .load and classify(f64, program, body[4]) == op and
            isSwap(body[2]) and isSwap(body[5]),
        else => false,
    };
}

fn isSwap(instruction: p.Instruction) bool {
    return instruction == .word and instruction.word == .fswap;
}

pub fn isRecurrence(pairing: p.Pairing) bool {
    return pairing.length == 0 and pairing.peak == recurrence_marker.peak;
}

fn binary(word: p.Word, x: anytype, y: @TypeOf(x)) @TypeOf(x) {
    @setFloatMode(.strict);
    return switch (word) {
        .fadd => x + y,
        .fsub => x - y,
        .fmul => x * y,
        .fdiv => x / y,
        else => unreachable,
    };
}

fn operand(comptime Float: type, instruction: p.Instruction, args: []const p.Value) Float {
    const value = switch (instruction) {
        .float => |value| value,
        .param => |index| args[index].float,
        else => unreachable,
    };
    return if (Float == f32) @floatCast(value) else value;
}

/// A stack swap after each update restores the original order after both.
pub fn runRecurrence(body: []const p.Instruction, args: []const p.Value, top: *[2]f64, count: u32) void {
    @setFloatMode(.strict);
    const deltas: Lanes(f64) = .{ operand(f64, body[3], args), operand(f64, body[0], args) };
    var lanes: Lanes(f64) = top.*;
    switch (body[1].word) {
        inline .fadd, .fsub, .fmul, .fdiv => |op| {
            for (0..count) |_| lanes = binary(op, lanes, deltas);
        },
        else => unreachable,
    }
    top.* = lanes;
}

fn gather(comptime Float: type, expressions: [laneCount(Float)][]const p.Instruction, index: usize, args: []const p.Value) Lanes(Float) {
    var values: Lanes(Float) = undefined;
    inline for (expressions, 0..) |expression, lane| values[lane] = operand(Float, expression[index], args);
    return values;
}

pub noinline fn evaluate(comptime Float: type, instructions: []const p.Instruction, length: usize, args: []const p.Value) Lanes(Float) {
    @setFloatMode(.strict);
    var expressions: [laneCount(Float)][]const p.Instruction = undefined;
    inline for (&expressions, 0..) |*expression, lane| {
        expression.* = instructions[lane * length ..][0 .. length - 1];
    }
    const first = expressions[0];
    if (comptime p.packing == .short) {
        if (first.len == 3) {
            const x = gather(Float, expressions, 0, args);
            const y = if (first[1] == .word) x else gather(Float, expressions, 1, args);
            return binary(first[2].word, x, y);
        }
    }
    var stack: [max_peak]Lanes(Float) = undefined;
    var depth: usize = 0;
    for (first, 0..) |instruction, index| {
        switch (instruction) {
            .float, .param => {
                stack[depth] = gather(Float, expressions, index, args);
                depth += 1;
            },
            .word => |word| {
                if (word == .fdup) {
                    stack[depth] = stack[depth - 1];
                    depth += 1;
                } else {
                    depth -= 1;
                    const x = stack[depth - 1];
                    const y = stack[depth];
                    stack[depth - 1] = binary(word, x, y);
                }
            },
            else => unreachable,
        }
    }
    return stack[0];
}
