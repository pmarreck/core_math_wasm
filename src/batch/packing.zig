const std = @import("std");
const p = @import("program.zig");

const max_length = std.math.maxInt(u5);
const max_peak = std.math.maxInt(u3);
const Lanes = @Vector(2, f64);
pub const recurrence_cost = 7;
const recurrence_marker: p.Pairing = .{ .peak = 1 };

const Step = enum { load, add, sub, mul, div, dup, emit, barrier };

fn classify(program: *const p.Program, instruction: p.Instruction) Step {
    return switch (instruction) {
        .float => .load,
        .param => |index| if (program.kinds[index] == .float) .load else .barrier,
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

fn compatible(program: *const p.Program, a: Span, b: Span) bool {
    if (a.length != b.length or a.start + a.length != b.start) return false;
    for (0..a.length - 1) |i| {
        if (classify(program, program.instructions[a.start + i]) !=
            classify(program, program.instructions[b.start + i])) return false;
    }
    return true;
}

/// Match consecutive, self-contained postfix expressions of the same shape.
/// Each starts with an empty local stack and ends by emitting its only value.
pub fn analyze(program: *p.Program) void {
    @memset(program.pairings[0..program.count], .{});
    program.has_pairings = false;
    var prior: ?Span = null;
    var start: usize = 0;
    var depth: usize = 0;
    var peak: usize = 0;
    var arithmetic = false;

    for (program.instructions[0..program.count], 0..) |instruction, index| {
        if (instruction == .control and instruction.control.word == .times and
            matchesRecurrence(program, index + 1, instruction.control.target))
        {
            program.pairings[index] = recurrence_marker;
            program.has_pairings = true;
        }
        const length = index - start + 1;
        const step = classify(program, instruction);
        if (step == .emit and depth == 1 and arithmetic and length <= max_length) {
            const current: Span = .{ .start = start, .length = @intCast(length), .peak = @intCast(peak) };
            if (prior) |previous| {
                if (compatible(program, previous, current)) {
                    program.pairings[previous.start] = .{ .length = previous.length, .peak = previous.peak };
                    program.has_pairings = true;
                    prior = null;
                } else prior = current;
            } else prior = current;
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
            prior = null;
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
    const op = classify(program, body[1]);
    return switch (op) {
        .add, .sub, .mul, .div => classify(program, body[0]) == .load and
            classify(program, body[3]) == .load and classify(program, body[4]) == op and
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

fn binary(word: p.Word, x: Lanes, y: Lanes) Lanes {
    @setFloatMode(.strict);
    return switch (word) {
        .fadd => x + y,
        .fsub => x - y,
        .fmul => x * y,
        .fdiv => x / y,
        else => unreachable,
    };
}

fn operand(instruction: p.Instruction, args: []const p.Value) f64 {
    return switch (instruction) {
        .float => |value| value,
        .param => |index| args[index].float,
        else => unreachable,
    };
}

/// A stack swap after each update restores the original order after both.
pub fn runRecurrence(body: []const p.Instruction, args: []const p.Value, top: *[2]f64, count: u32) void {
    @setFloatMode(.strict);
    const deltas: Lanes = .{ operand(body[3], args), operand(body[0], args) };
    var lanes: Lanes = top.*;
    switch (body[1].word) {
        inline .fadd, .fsub, .fmul, .fdiv => |op| {
            for (0..count) |_| lanes = binary(op, lanes, deltas);
        },
        else => unreachable,
    }
    top.* = lanes;
}

pub noinline fn evaluate(a: []const p.Instruction, b: []const p.Instruction, args: []const p.Value) Lanes {
    @setFloatMode(.strict);
    if (comptime p.packing == .short) {
        if (a.len == 3) {
            const x: Lanes = .{ operand(a[0], args), operand(b[0], args) };
            const y: Lanes = if (a[1] == .word) x else .{ operand(a[1], args), operand(b[1], args) };
            return binary(a[2].word, x, y);
        }
    }
    var stack: [max_peak]Lanes = undefined;
    var depth: usize = 0;
    for (a, b) |left, right| {
        switch (left) {
            .float, .param => {
                stack[depth] = .{ operand(left, args), operand(right, args) };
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
