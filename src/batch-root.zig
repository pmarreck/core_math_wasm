const std = @import("std");
const p = @import("batch/program.zig");
const template = @import("batch/template.zig");
const lower = @import("batch/lower.zig");
const lower_rows = @import("batch/lower-rows.zig");
const lower_registers = @import("batch/lower-registers.zig");
const RegisterSums = @import("batch/register-sums.zig").Sums;
const registers = @import("batch/registers.zig");
const vm = @import("batch/vm.zig");
const packing = @import("batch/packing.zig");
const wide_float = @import("batch/wide-float.zig");
const options = @import("options");
const directed = @import("wasm/directed-rounding.zig");
const kernels = @import("batch/kernels.zig");
const CompileInfo = @import("batch/compile-info.zig").Info;

comptime {
    _ = @import("wasm/ieee.zig");
    _ = @import("atan2-fallback.zig");
    _ = @import("sincos.zig");
    _ = @import("wasm/small-kernels.zig");
    _ = @import("wasm/wide-kernels.zig");
    _ = @import("wasm/extended-kernels.zig");
}

const Slot = struct {
    program: p.Program = undefined,
    generation: u28 = 0,
    live: bool = false,
};

var slots: [8]Slot = @splat(.{});
var bound: u32 = 0;
var arguments: vm.Arguments = .{};
var source: [template.max_len]u8 = undefined;
var kinds: [p.max_params]u8 = undefined;
var wire_arguments: [p.max_params]u64 = undefined;
var wire_high: [p.max_params]u64 = undefined;
var data: [p.max_data]f64 = undefined;
var seed_bytes: [32]u8 = undefined;
var matrices: vm.Matrices = .{};
var output: [p.max_output]f64 = undefined;
var output_count: usize = 0;
var results: vm.Results = .{};
var direct_pair: [2]f64 = undefined;
var status: p.Status = .ok;
var compile_info: CompileInfo = .{};

fn setStatus(new: p.Status) u32 {
    status = new;
    return @backingInt(new);
}

fn resolve(handle: u32) ?*Slot {
    const slot = &slots[handle & 7];
    return if (slot.live and slot.generation == handle >> 3) slot else null;
}

fn clearResult() void {
    results.count = 0;
    results.text.reset();
    results.dump.int_kind = 0;
    output_count = 0;
}

export fn batch_buffer(region: u32) usize {
    return switch (region) {
        0 => @intFromPtr(&source),
        1 => @intFromPtr(&kinds),
        2 => @intFromPtr(&wire_arguments),
        3 => @intFromPtr(&data),
        4 => @intFromPtr(&seed_bytes),
        5 => @intFromPtr(&output),
        6 => @intFromPtr(&results.cells),
        7 => @intFromPtr(&wire_high),
        8 => @intFromPtr(&results.high),
        9 => @intFromPtr(&compile_info),
        10 => @intFromPtr(&results.text.bytes[0]),
        11 => @intFromPtr(&results.text.bytes[1]),
        12 => @intFromPtr(&results.text.stdout_positions),
        13 => @intFromPtr(&direct_pair),
        14 => @intFromPtr(&results.dump),
        else => 0,
    };
}

export fn batch_compile(source_len: u32, argc: u32) u32 {
    compile_info = .{};
    if (source_len > p.max_source or argc > kinds.len) {
        _ = setStatus(.input_limit);
        return 0;
    }
    const index = freeSlot() orelse return 0;
    const program = &slots[index].program;
    if (setStatus(program.compile(source[0..source_len], kinds[0..argc], &compile_info)) != 0) return 0;
    const handle = publish(index);
    if (handle != 0) {
        compile_info.types = @as(u16, @bitCast(program.types));
        for (program.kinds[0..argc], kinds[0..argc]) |kind, *wire| wire.* = @backingInt(kind);
    }
    return handle;
}

fn freeSlot() ?usize {
    for (&slots, 0..) |*slot, index| {
        if (!slot.live and slot.generation != std.math.maxInt(u28)) return index;
    }
    _ = setStatus(.storage_full);
    return null;
}

fn publish(index: usize) u32 {
    const slot = &slots[index];
    if (options.selected_batch and !kernels.supports(&slot.program)) {
        _ = setStatus(.unsupported_kernel);
        return 0;
    }
    if (comptime p.pack_expressions) {
        slot.program.has_pairings = false;
        switch (slot.program.types.precision) {
            .f64 => packing.analyze(f64, &slot.program),
            .f32 => if (slot.program.types.c_rounding == .nearest_even) packing.analyze(f32, &slot.program),
            else => {},
        }
    }
    slot.generation += 1;
    slot.live = true;
    return (@as(u32, slot.generation) << 3) | @as(u32, @intCast(index));
}

export fn batch_export_template(handle: u32) usize {
    const slot = resolve(handle) orelse {
        _ = setStatus(.invalid_handle);
        return 0;
    };
    _ = setStatus(.ok);
    return template.encode(&slot.program, &source);
}

export fn batch_lower(handle: u32, result_count: u32) usize {
    return lowerProgram(handle, result_count, null);
}

export fn batch_lower_pair(handle: u32, result_count: u32) usize {
    return lowerProgram(handle, result_count, @intFromPtr(&direct_pair));
}

export fn batch_lower_rows(handle: u32, result_count: u32, uniform: u64, simd: u32) usize {
    const slot = resolve(handle) orelse {
        _ = setStatus(.invalid_handle);
        return 0;
    };
    if (result_count > kinds.len or simd > 1) {
        _ = setStatus(if (result_count > kinds.len) .result_limit else .arg_type);
        return 0;
    }
    const length = lower_rows.encode(&slot.program, kinds[0..result_count], uniform, simd != 0, &source) catch |err|
        return lowerFailure(err);
    _ = setStatus(.ok);
    return length;
}

export fn batch_lower_registers(handle: u32, lanes: u32, uniform: u32, simd: u32) usize {
    return batch_lower_registers_banked(handle, lanes, uniform, simd, registers.all_banks);
}

export fn batch_lower_registers_banked(handle: u32, lanes: u32, uniform: u32, simd: u32, banks: u32) usize {
    return batch_lower_registers_sum(handle, lanes, uniform, simd, banks, 0);
}

export fn batch_lower_registers_sum(handle: u32, lanes: u32, uniform: u32, simd: u32, banks: u32, sum_columns: u32) usize {
    const slot = resolve(handle) orelse {
        _ = setStatus(.invalid_handle);
        return 0;
    };
    if (lanes == 0 or lanes > registers.max_lanes) {
        _ = setStatus(.input_limit);
        return 0;
    }
    const mask = std.math.cast(registers.Mask, uniform);
    const bank_mask = std.math.cast(registers.Banks, banks);
    const sums = RegisterSums.decode(sum_columns);
    if (mask == null or bank_mask == null or banks == 0 or simd > 1 or sums == null) {
        _ = setStatus(.arg_type);
        return 0;
    }
    const length = lower_registers.encode(&slot.program, lanes, mask.?, simd != 0, bank_mask.?, sums.?, &source) catch |err|
        return lowerFailure(err);
    _ = setStatus(.ok);
    return length;
}

fn lowerProgram(handle: u32, result_count: u32, pair_address: ?usize) usize {
    const slot = resolve(handle) orelse {
        _ = setStatus(.invalid_handle);
        return 0;
    };
    if (result_count > kinds.len) {
        _ = setStatus(.result_limit);
        return 0;
    }
    const length = lower.encode(&slot.program, kinds[0..result_count], pair_address, &source) catch |err|
        return lowerFailure(err);
    _ = setStatus(.ok);
    return length;
}

fn lowerFailure(err: error{ NotLowerable, ResultShape, Underflow, ArgumentType }) usize {
    _ = setStatus(switch (err) {
        error.NotLowerable => .not_lowerable,
        error.ResultShape => .result_shape,
        error.Underflow => .underflow,
        error.ArgumentType => .arg_type,
    });
    return 0;
}

export fn batch_install_template(len: u32) u32 {
    if (len > template.max_len) {
        _ = setStatus(.input_limit);
        return 0;
    }
    const index = freeSlot() orelse return 0;
    if (setStatus(template.decode(&slots[index].program, source[0..len])) != 0) return 0;
    return publish(index);
}

export fn batch_release(handle: u32) u32 {
    const slot = resolve(handle) orelse return setStatus(.invalid_handle);
    slot.live = false;
    if (bound == handle) bound = 0;
    return setStatus(.ok);
}

export fn batch_bind(handle: u32, argc: u32) u32 {
    bound = 0;
    clearResult();
    const slot = resolve(handle) orelse return setStatus(.invalid_handle);
    if (argc != slot.program.arity) return setStatus(.arity);
    for (wire_arguments[0..argc], kinds[0..argc], slot.program.kinds[0..argc], arguments.values[0..argc], 0..) |bits, kind, expected, *arg, index| {
        if (kind != @backingInt(expected)) return setStatus(.arg_type);
        arg.* = switch (expected) {
            .int => .{ .int = @bitCast(bits) },
            .float => .{ .float = @bitCast(bits) },
            .u32 => .{ .int = std.math.cast(u32, bits) orelse return setStatus(.arg_type) },
            .i32 => .{ .int = @as(i32, @bitCast(std.math.cast(u32, bits) orelse return setStatus(.arg_type))) },
            .f32 => .{ .float = @as(f32, @bitCast(std.math.cast(u32, bits) orelse return setStatus(.arg_type))) },
            .b16, .bf16 => .{ .short = std.math.cast(u16, bits) orelse return setStatus(.arg_type) },
            .b80, .b128 => blk: {
                const high = wire_high[index];
                const format = slot.program.types.precision.wide().?;
                if (!wide_float.canonical(format, wide_float.combine(bits, high))) return setStatus(.arg_type);
                arguments.high[index] = high;
                break :blk .{ .wide = bits };
            },
        };
    }
    bound = handle;
    return setStatus(.ok);
}

export fn batch_run(data_len: u32, seed: u64, stream: u64, secure_seed_len: u32) u32 {
    clearResult();
    defer std.crypto.secureZero(u8, &seed_bytes);
    if (data_len > data.len or (secure_seed_len != 0 and secure_seed_len != seed_bytes.len)) return setStatus(.input_limit);
    const slot = resolve(bound) orelse return setStatus(.not_bound);
    results.text.mode = slot.program.types.text_mode;
    results.text.limits = slot.program.limits;
    const previous = if (options.c_rounding) directed.setDirection(slot.program.types.c_rounding) else {};
    defer if (options.c_rounding) {
        _ = directed.setDirection(previous);
    };
    matrices.count = 0;
    const outcome = vm.evaluate(
        &slot.program,
        &arguments,
        data[0..data_len],
        &matrices,
        seed,
        stream,
        if (secure_seed_len == 0) null else &seed_bytes,
        &results,
    );
    if (outcome == .ok) {
        const values = matrices.output();
        @memcpy(output[0..values.len], values);
        output_count = values.len;
    } else clearResult();
    return setStatus(outcome);
}

export fn batch_status() u32 {
    return @backingInt(status);
}

export fn batch_result_count() usize {
    return results.count;
}

export fn batch_output_count() usize {
    return output_count;
}

export fn batch_byte_counts() u32 {
    return @as(u32, results.text.used[0]) | (@as(u32, results.text.used[1]) << 16);
}
