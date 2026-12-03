const std = @import("std");
const p = @import("program.zig");
const packing = @import("packing.zig");
const Loop = @import("loop.zig").Loop;
const Machine = @import("machine.zig").Machine;

const storage = @import("storage.zig");
pub const Results = storage.Results;
pub const Matrices = storage.Matrices;
pub const Arguments = storage.Arguments;
const float_stacks = @import("options").float_stacks;

pub fn evaluate(
    program: *const p.Program,
    args: *const Arguments,
    data: []const f64,
    matrices: *Matrices,
    seed: u64,
    stream: u64,
    secure_seed: ?*const [32]u8,
    results: *Results,
) p.Status {
    return switch (program.types.intKind()) {
        .int => evaluateFloat(i64, program, args, data, matrices, seed, stream, secure_seed, results),
        .u32 => evaluateFloat(u32, program, args, data, matrices, seed, stream, secure_seed, results),
        .i32 => evaluateFloat(i32, program, args, data, matrices, seed, stream, secure_seed, results),
        else => unreachable,
    };
}

fn evaluateFloat(
    comptime Int: type,
    program: *const p.Program,
    args: *const Arguments,
    data: []const f64,
    matrices: *Matrices,
    seed: u64,
    stream: u64,
    secure_seed: ?*const [32]u8,
    results: *Results,
) p.Status {
    return switch (program.types.precision) {
        .f64 => evaluateTyped(Int, f64, program, args, data, matrices, seed, stream, secure_seed, results),
        .f32 => if (float_stacks == .f64) .unsupported_stack_type else evaluateTyped(Int, f32, program, args, data, matrices, seed, stream, secure_seed, results),
        .b16, .bf16 => if (float_stacks != .full) .unsupported_stack_type else evaluateTyped(Int, u16, program, args, data, matrices, seed, stream, secure_seed, results),
        .b80 => if (float_stacks != .full) .unsupported_stack_type else evaluateTyped(Int, f80, program, args, data, matrices, seed, stream, secure_seed, results),
        .b128 => if (float_stacks != .full) .unsupported_stack_type else evaluateTyped(Int, f128, program, args, data, matrices, seed, stream, secure_seed, results),
        else => unreachable,
    };
}

fn evaluateTyped(
    comptime Int: type,
    comptime Float: type,
    program: *const p.Program,
    args: *const Arguments,
    data: []const f64,
    matrices: *Matrices,
    seed: u64,
    stream: u64,
    secure_seed: ?*const [32]u8,
    results: *Results,
) p.Status {
    var vm: Machine(Int, Float) = .{
        .data = data,
        .matrices = matrices,
        .results = results,
        .seed = seed,
        .stream = stream,
        .secure_seed = secure_seed,
        .short_format = if (Float == u16) program.types.precision.short().? else {},
    };
    defer if (vm.secure_initialized) std.crypto.secureZero(u8, std.mem.asBytes(&vm.secure));
    if (comptime p.pack_expressions and (Float == f64 or Float == f32)) {
        if (program.has_pairings) return execute(Int, Float, true, program, args, &vm);
    }
    return execute(Int, Float, false, program, args, &vm);
}

fn execute(comptime Int: type, comptime Float: type, comptime use_packing: bool, program: *const p.Program, args: *const Arguments, vm: *Machine(Int, Float)) p.Status {
    var ip: usize = 0;
    var frames: [p.max_depth]Loop(Int) = undefined;
    var depth: usize = 0;
    forLoop: while (ip < program.count) {
        if (comptime use_packing) {
            const pair = program.pairings[ip];
            const length: usize = pair.length;
            const width = packing.laneCount(Float);
            const cost: u32 = width * @as(u32, pair.length);
            // The scalar path reports the original first error if any bound
            // would be crossed partway through these instructions.
            if (length != 0 and vm.nf + pair.peak <= p.max_stack and
                vm.results.cells.len - vm.results.count >= width and vm.charge(cost))
            {
                const lanes = packing.evaluate(Float, program.instructions[ip..][0 .. width * length], length, &args.values);
                const Bits = @Int(.unsigned, @bitSizeOf(Float));
                const kind: p.Kind = if (Float == f32) .f32 else .float;
                inline for (0..width) |lane| _ = vm.results.emit(kind, @as(Bits, @bitCast(lanes[lane])));
                ip += width * length;
                continue;
            }
        }
        if (!vm.charge(1)) return .work_limit;
        const instruction = program.instructions[ip];
        ip += 1;
        switch (instruction) {
            .register => return .not_lowerable,
            .int => |value| {
                const status = vm.pushInt(@intCast(value));
                if (status != .ok) return status;
            },
            .float => |value| {
                const status = vm.push(.{ .float = value }, 0);
                if (status != .ok) return status;
            },
            .short => |bits| {
                const status = vm.push(.{ .short = bits }, 0);
                if (status != .ok) return status;
            },
            .wide => |bits| {
                if (Float != f80 and Float != f128) return .arg_type;
                const status = vm.push(.{ .wide = bits }, program.literal_high[ip - 1]);
                if (status != .ok) return status;
            },
            .param => |slot| {
                const value = args.values[slot];
                const high = if ((Float == f80 or Float == f128) and value == .wide) args.high[slot] else 0;
                const status = vm.push(value, high);
                if (status != .ok) return status;
            },
            .word => |word| {
                const status = vm.word(word);
                if (status != .ok) return status;
            },
            .control => |op| switch (op.word) {
                .times => {
                    if (vm.ni == 0) return .underflow;
                    const n = vm.popInt();
                    if (n < 0 or n > p.max_repeats) return .loop_limit;
                    if (n == 0) {
                        ip = op.target;
                        continue :forLoop;
                    }
                    if (comptime use_packing and Float == f64) {
                        if (packing.isRecurrence(program.pairings[ip - 1]) and
                            vm.nf >= 2 and vm.nf < p.max_stack and
                            vm.charge(@as(u32, @intCast(n)) * packing.recurrence_cost))
                        {
                            packing.runRecurrence(program.instructions[ip..op.target], &args.values, vm.floats[vm.nf - 2 ..][0..2], @intCast(n));
                            ip = op.target;
                            continue :forLoop;
                        }
                    }
                    frames[depth] = .{ .remaining = @intCast(n) };
                    depth += 1;
                },
                .end => if (frames[depth - 1].again()) {
                    ip = op.target;
                } else {
                    depth -= 1;
                },
                .@"if" => {
                    if (vm.ni == 0) return .underflow;
                    if (vm.popInt() == 0) ip = op.target;
                },
                .@"else", .repeat => ip = op.target,
                .then => {},
                .begin => {
                    frames[depth] = .{};
                    depth += 1;
                },
                .until => {
                    if (vm.ni == 0) return .underflow;
                    if (vm.popInt() != 0) {
                        depth -= 1;
                    } else {
                        if (!frames[depth - 1].again()) return .loop_limit;
                        ip = op.target;
                    }
                },
                .@"while" => {
                    if (vm.ni == 0) return .underflow;
                    if (vm.popInt() == 0) {
                        depth -= 1;
                        ip = op.target;
                    } else {
                        const frame = &frames[depth - 1];
                        if (frame.remaining == 0) return .loop_limit;
                        frame.remaining -= 1;
                    }
                },
                .do => {
                    if (vm.ni < 2) return .underflow;
                    const start = vm.popInt();
                    frames[depth] = .{ .index = start, .limit = vm.popInt() };
                    depth += 1;
                },
                .loop, .@"+loop" => {
                    const frame = &frames[depth - 1];
                    const done = if (op.word == .loop) done: {
                        frame.index +%= 1;
                        break :done frame.index == frame.limit;
                    } else done: {
                        if (vm.ni == 0) return .underflow;
                        const step = vm.popInt();
                        if (step == 0) return .loop_limit;
                        break :done frame.advance(step);
                    };
                    if (done) {
                        depth -= 1;
                    } else {
                        if (!frame.again()) return .loop_limit;
                        ip = op.target;
                    }
                },
                .i => {
                    const status = vm.pushInt(frames[depth - 1 - op.target].index);
                    if (status != .ok) return status;
                },
                .dump => {
                    vm.results.dump.capture(program.types, vm.ints[0..vm.ni], vm.floats[0..vm.nf]);
                    return .ok;
                },
            },
        }
    }
    return if (vm.ni == 0 and vm.nf == 0) .ok else .final_shape;
}
