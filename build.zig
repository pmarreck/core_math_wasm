const std = @import("std");
const arithmetic = @import("src/wasm/scalar-arithmetic.zig");
const Packing = enum { none, generic, short };
const FloatStacks = arithmetic.FloatStacks;
const Kernel = struct {
    symbol: []const u8,
    source: []const u8,
    mpfr: []const u8,
    precision: []const u8,
    headers: []const []const u8 = &.{},
    wasmPatch: ?[]const u8 = null,
    wasmDependencies: []const []const u8 = &.{},
    zigPort: bool = false,
    nearestFenv: bool = false,
    arity: u8 = 1,
    results: u8 = 1,
};

pub fn build(b: *std.Build) void {
    const optimize = b.standardOptimizeOption(.{});
    const batch = b.option(bool, "batch", "Build the batching module") orelse false;
    const selective = b.option(bool, "selected-scalar", "Build only the specified scalar exports") orelse false;
    const c_rounding = b.option(bool, "c-rounding", "Use the constrained CORE-MATH floating-point environment") orelse false;
    const simd = b.option(bool, "simd", "Use standard Wasm SIMD") orelse false;
    const target = b.resolveTargetQuery(.{
        .cpu_arch = .wasm32,
        .os_tag = .freestanding,
        .cpu_features_add = std.Target.wasm.featureSet(if (simd) &.{.simd128} else &.{}),
        .cpu_features_sub = std.Target.wasm.featureSet(if (simd) &.{.relaxed_simd} else &.{ .simd128, .relaxed_simd }),
    });
    const options = b.addOptions();
    options.addOption(bool, "c_rounding", c_rounding);
    options.addOption(bool, "batch", batch);
    options.addOption(bool, "selected_batch", batch and selective);
    const float_stacks = b.option(FloatStacks, "float-stacks", "Worth float stacks included in the module") orelse .full;
    const stack_arithmetic = b.option(bool, "stack-arithmetic", "Match arithmetic exports to Worth float stacks") orelse false;
    const arithmetic_stacks = if (batch and stack_arithmetic) float_stacks else .full;
    options.addOption(FloatStacks, "float_stacks", float_stacks);
    options.addOption(FloatStacks, "arithmetic_float_stacks", arithmetic_stacks);
    options.addOption(bool, "broken_fma", b.option(bool, "broken-fma", "Unfused test control") orelse false);
    const guard_control = b.option(bool, "rounding-guard-control", "Expose rounding guard outcomes in the test control") orelse false;
    options.addOption(bool, "uncertified_atan2", guard_control);
    options.addOption(Packing, "packing", b.option(Packing, "packing", "SIMD guest expression packing strategy") orelse .short);
    const root = b.createModule(.{
        .root_source_file = b.path(if (batch) "src/batch-root.zig" else if (c_rounding) "src/directed-root.zig" else "src/root.zig"),
        .target = target,
        .optimize = optimize,
        .strip = true,
    });
    const selected = std.json.parseFromSlice([]Kernel, b.allocator, @embedFile("selected-kernels.json"), .{}) catch @panic("invalid selected-kernels.json");
    const linked = std.json.parseFromSlice([]Kernel, b.allocator, @embedFile("linked-kernels.json"), .{}) catch @panic("invalid linked-kernels.json");
    if (batch) {
        const inventory = std.json.parseFromSlice([]Kernel, b.allocator, @embedFile("kernels.json"), .{}) catch @panic("invalid kernels.json");
        const symbols = b.allocator.alloc([]const u8, inventory.value.len) catch @panic("out of memory");
        const precisions = b.allocator.alloc([]const u8, inventory.value.len) catch @panic("out of memory");
        for (inventory.value, symbols, precisions) |kernel, *symbol, *precision| {
            symbol.* = kernel.symbol;
            precision.* = kernel.precision;
        }
        options.addOption([]const []const u8, "all_kernel_symbols", symbols);
        options.addOption([]const []const u8, "all_kernel_precisions", precisions);
    }
    const scalar_support = if (batch) &.{} else scalarSupportExports(b, selected.value, selective);
    const base_support = if (batch)
        (std.json.parseFromSlice([][]const u8, b.allocator, @embedFile("batch-exports.json"), .{}) catch @panic("invalid batch-exports.json")).value
    else
        scalar_support;
    const support = std.mem.concat(b.allocator, []const u8, &.{ base_support, arithmetic.names(arithmetic_stacks) }) catch @panic("out of memory");
    const extras = if (c_rounding) directedExports(b, options, selected.value, support) else support;
    const names = b.allocator.alloc([]const u8, selected.value.len + extras.len) catch @panic("out of memory");
    for (selected.value, names[0..selected.value.len]) |kernel, *name| name.* = kernel.symbol;
    @memcpy(names[selected.value.len..], extras);
    options.addOption([]const []const u8, "kernel_symbols", names[0..selected.value.len]);
    options.addOption([]const []const u8, "support_symbols", extras);
    root.addOptions("options", options);
    if (batch) {
        root.addObjectFile(b.path("format-libc/libc-printscan-long-double.a"));
        root.addObjectFile(b.path("format-libc/libc.a"));
    }
    const c_flags = [_][]const u8{ "-std=c11", "-O2", "-fno-fast-math", "-ffp-contract=off", "-ffunction-sections", "-fdata-sections" };
    const nearest_flags = c_flags ++ [_][]const u8{"-Isrc/wasm/nearest-env"};
    const pow_guard_flags = nearest_flags ++ [_][]const u8{"-DCORE_MATH_WASM_TEST_POW_GUARD"};
    const binary_guard_flags = nearest_flags ++ [_][]const u8{"-DCORE_MATH_WASM_TEST_ROUNDING_GUARDS"};
    const half_abi_flags = [_][]const u8{
        "-Xclang", "-fnative-half-type", "-Xclang", "-fnative-half-arguments-and-returns",
    };
    const half_wrapper_flags = c_flags ++ half_abi_flags;
    for (linked.value) |kernel| {
        if (std.mem.eql(u8, kernel.precision, "binary16")) {
            root.addCSourceFile(.{ .file = b.path("src/wasm/binary16-abi.c"), .flags = &half_wrapper_flags });
            break;
        }
    }
    for (linked.value) |kernel| {
        if (c_rounding and std.mem.eql(u8, kernel.precision, "binary32")) {
            root.addObjectFile(b.path(b.fmt("directed/{s}.ll", .{kernel.symbol})));
            continue;
        }
        if (kernel.zigPort) continue;
        const flags: []const []const u8 = if (guard_control and std.mem.eql(u8, kernel.symbol, "cr_pow"))
            &pow_guard_flags
        else if (guard_control and (std.mem.eql(u8, kernel.symbol, "cr_atan2") or std.mem.eql(u8, kernel.symbol, "cr_atan2pi") or std.mem.eql(u8, kernel.symbol, "cr_compoundf")))
            &binary_guard_flags
        else if (kernel.nearestFenv)
            &nearest_flags
        else
            &c_flags;
        const effective_flags = if (std.mem.eql(u8, kernel.precision, "binary16")) blk: {
            const half_names = [_][]const u8{ "-D_Float16=__fp16", b.fmt("-D{s}=coremath_{s}", .{ kernel.symbol, kernel.symbol }) };
            break :blk std.mem.concat(b.allocator, []const u8, &.{ flags, &half_abi_flags, &half_names }) catch @panic("out of memory");
        } else if (std.mem.eql(u8, kernel.precision, "binaryb16")) blk: {
            const float_carrier = [_][]const u8{ "-D__bf16=float", b.fmt("-D{s}=coremath_{s}", .{ kernel.symbol, kernel.symbol }) };
            break :blk std.mem.concat(b.allocator, []const u8, &.{ flags, &float_carrier }) catch @panic("out of memory");
        } else flags;
        root.addCSourceFile(.{
            .file = b.path(b.fmt("upstream/{s}", .{kernel.source})),
            .flags = effective_flags,
        });
    }
    root.export_symbol_names = names;
    const lib = b.addExecutable(.{ .name = "core-math", .root_module = root });
    lib.entry = .disabled;
    lib.link_gc_sections = true;
    lib.stack_size = 65536;
    lib.initial_memory = (if (batch) @as(u64, 65) else 18) * 65536;
    lib.max_memory = lib.initial_memory;
    b.installArtifact(lib);
    b.getInstallStep().dependOn(&b.addInstallFile(lib.getEmittedLlvmIr(), "share/core-math/root.ll").step);
}

fn directedExports(b: *std.Build, options: *std.Build.Step.Options, kernels: []const Kernel, support: []const []const u8) []const []const u8 {
    const raw = b.allocator.alloc([]const u8, kernels.len) catch @panic("out of memory");
    const arity = b.allocator.alloc(u8, kernels.len) catch @panic("out of memory");
    const results = b.allocator.alloc(u8, kernels.len) catch @panic("out of memory");
    const symbols = b.allocator.alloc([]const u8, kernels.len) catch @panic("out of memory");
    var count: usize = 0;
    for (kernels) |kernel| {
        if (!std.mem.eql(u8, kernel.precision, "binary32")) continue;
        if (!std.mem.startsWith(u8, kernel.symbol, "cr_")) @panic("C rounding requires named binary32 kernels");
        symbols[count] = kernel.symbol;
        raw[count] = b.fmt("cm_{s}_bits", .{kernel.symbol[3..]});
        arity[count] = kernel.arity;
        results[count] = kernel.results;
        count += 1;
    }
    options.addOption([]const []const u8, "directed_symbols", symbols[0..count]);
    options.addOption([]const []const u8, "raw_symbols", raw[0..count]);
    options.addOption([]const u8, "kernel_arity", arity[0..count]);
    options.addOption([]const u8, "kernel_results", results[0..count]);
    return std.mem.concat(b.allocator, []const u8, &.{ support, &.{ "cm_fesetround", "cm_fegetround" }, raw[0..count] }) catch @panic("out of memory");
}

fn scalarSupportExports(b: *std.Build, kernels: []const Kernel, selective: bool) []const []const u8 {
    const buffers = .{
        .{ "cr_sincos", "", "cm_sincos64_buffer" },
        .{ "cr_sincosf", "", "cm_sincos32_buffer" },
        .{ "cr_sincosf16", "cr_sincos_bf16", "cm_sincos16_buffer" },
    };
    var names: std.ArrayList([]const u8) = .empty;
    names.appendSlice(b.allocator, &.{ "cm_sqrt32", "cm_sqrt64", "cm_binary80_buffer", "cm_binary128_buffer" }) catch @panic("out of memory");
    if (!selective) names.appendSlice(b.allocator, &.{ "cm_fma32", "cm_fma64" }) catch @panic("out of memory");
    inline for (buffers) |entry| {
        for (kernels) |kernel| {
            if (!std.mem.eql(u8, kernel.symbol, entry[0]) and !std.mem.eql(u8, kernel.symbol, entry[1]) and
                !std.mem.eql(u8, kernel.precision, entry[0])) continue;
            names.append(b.allocator, entry[2]) catch @panic("out of memory");
            break;
        }
    }
    return names.items;
}
