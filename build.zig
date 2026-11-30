const std = @import("std");

pub fn build(b: *std.Build) void {
    const optimize = b.standardOptimizeOption(.{});
    const target = b.resolveTargetQuery(.{
        .cpu_arch = .wasm32,
        .os_tag = .freestanding,
        .cpu_features_sub = std.Target.wasm.featureSet(&.{ .simd128, .relaxed_simd }),
    });
    const options = b.addOptions();
    options.addOption(bool, "broken_fma", b.option(bool, "broken-fma", "Unfused test control") orelse false);
    const root = b.createModule(.{
        .root_source_file = b.path("src/root.zig"),
        .target = target,
        .optimize = optimize,
        .strip = true,
    });
    root.addOptions("options", options);
    const Kernel = struct { symbol: []const u8, source: []const u8, mpfr: []const u8, precision: []const u8 };
    const parsed = std.json.parseFromSlice([]Kernel, b.allocator, @embedFile("kernels.json"), .{}) catch @panic("invalid kernels.json");
    const names = b.allocator.alloc([]const u8, parsed.value.len + 2) catch @panic("out of memory");
    for (parsed.value, 0..) |kernel, i| {
        names[i] = kernel.symbol;
        root.addCSourceFile(.{
            .file = b.path(b.fmt("upstream/{s}", .{kernel.source})),
            .flags = &.{ "-std=c11", "-O2", "-fno-fast-math", "-ffp-contract=off", "-ffunction-sections", "-fdata-sections" },
        });
    }
    names[parsed.value.len] = "cm_fma32";
    names[parsed.value.len + 1] = "cm_fma64";
    root.export_symbol_names = names;
    const lib = b.addExecutable(.{ .name = "core-math", .root_module = root });
    lib.entry = .disabled;
    lib.link_gc_sections = true;
    lib.stack_size = 65536;
    lib.initial_memory = 131072;
    lib.max_memory = 131072;
    b.installArtifact(lib);
    b.getInstallStep().dependOn(&b.addInstallFile(lib.getEmittedLlvmIr(), "share/core-math/root.ll").step);
}
