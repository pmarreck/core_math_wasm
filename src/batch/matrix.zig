const builtin = @import("builtin");
const std = @import("std");

pub fn dot(a: []const f64, b: []const f64) f64 {
    @setFloatMode(.strict);
    var sum: f64 = 0;
    for (a, b) |x, y| sum += x * y;
    return sum;
}

pub fn multiply(a: []const f64, b: []const f64, out: []f64, m: usize, k: usize, n: usize) void {
    // Keeping the wider kernel separate preserves code generation for short rows.
    if (simd and n >= 16) return multiplyWide(a, b, out, m, k, n);
    multiplyDefault(a, b, out, m, k, n);
}

noinline fn multiplyDefault(a: []const f64, b: []const f64, out: []f64, m: usize, k: usize, n: usize) void {
    @setFloatMode(.strict);
    if (m == k and k == n) switch (n) {
        2 => return small(2, a, b, out),
        3 => return small(3, a, b, out),
        4 => return small(4, a, b, out),
        else => {},
    };
    for (0..m) |row| multiplyRow(a[row * k ..][0..k], b, out[row * n ..][0..n]);
}

const Pair = @Vector(2, f64);
const simd = builtin.cpu.arch == .wasm32 and std.Target.wasm.featureSetHas(builtin.cpu.features, .simd128);

fn loadPair(slice: []const f64, at: usize) Pair {
    return .{ slice[at], slice[at + 1] };
}

fn small(comptime n: usize, a: []const f64, b: []const f64, out: []f64) void {
    @setFloatMode(.strict);
    inline for (0..n) |row| {
        if (simd) {
            inline for (0..n / 2) |pair| {
                const col = pair * 2;
                var sum: Pair = @splat(0);
                inline for (0..n) |idx| {
                    sum += @as(Pair, @splat(a[row * n + idx])) * loadPair(b, idx * n + col);
                }
                out[row * n + col] = sum[0];
                out[row * n + col + 1] = sum[1];
            }
        }
        inline for (if (simd) n / 2 * 2 else 0..n) |col| {
            var sum: f64 = 0;
            inline for (0..n) |idx| sum += a[row * n + idx] * b[idx * n + col];
            out[row * n + col] = sum;
        }
    }
}

fn multiplyRow(a: []const f64, b: []const f64, out: []f64) void {
    @setFloatMode(.strict);
    const n = out.len;
    // Both lanes retain the scalar order of the products in their own column.
    if (simd) {
        var col: usize = 0;
        while (col + 1 < n) : (col += 2) {
            var sum: Pair = @splat(0);
            for (a, 0..) |x, idx| sum += @as(Pair, @splat(x)) * loadPair(b, idx * n + col);
            out[col] = sum[0];
            out[col + 1] = sum[1];
        }
    }
    for (if (simd) n / 2 * 2 else 0..n) |col| {
        var sum: f64 = 0;
        for (a, 0..) |x, idx| sum += x * b[idx * n + col];
        out[col] = sum;
    }
}

noinline fn multiplyWide(a: []const f64, b: []const f64, out: []f64, m: usize, k: usize, n: usize) void {
    for (0..m) |row| multiplyWideRow(a[row * k ..][0..k], b, out[row * n ..][0..n]);
}

fn multiplyWideRow(a: []const f64, b: []const f64, out: []f64) void {
    @setFloatMode(.strict);
    const n = out.len;
    // Each accumulator follows the original product order for its own column.
    if (simd) {
        var col: usize = 0;
        const pairs_per_block = 4;
        const columns_per_block = pairs_per_block * 2;
        while (col + columns_per_block <= n) : (col += columns_per_block) {
            var sums: [pairs_per_block]Pair = @splat(@as(Pair, @splat(0)));
            for (a, 0..) |x, idx| {
                const left: Pair = @splat(x);
                const start = idx * n + col;
                inline for (0..pairs_per_block) |pair| {
                    sums[pair] += left * loadPair(b, start + pair * 2);
                }
            }
            inline for (0..pairs_per_block) |pair| {
                out[col + pair * 2] = sums[pair][0];
                out[col + pair * 2 + 1] = sums[pair][1];
            }
        }
        while (col + 1 < n) : (col += 2) {
            var sum: Pair = @splat(0);
            for (a, 0..) |x, idx| sum += @as(Pair, @splat(x)) * loadPair(b, idx * n + col);
            out[col] = sum[0];
            out[col + 1] = sum[1];
        }
    }
    for (if (simd) n / 2 * 2 else 0..n) |col| {
        var sum: f64 = 0;
        for (a, 0..) |x, idx| sum += x * b[idx * n + col];
        out[col] = sum;
    }
}
