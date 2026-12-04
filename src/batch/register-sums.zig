const regs = @import("registers.zig");
const ops = @import("row-ops.zig");
const Writer = @import("wasm-writer.zig").Writer;
const Instruction = @import("program.zig").Instruction;

const unroll_limit = 8;

pub const Sums = struct {
    slots: [regs.bank_size]regs.Access = undefined,
    count: usize = 0,

    // Nibbles contain one-based f64 slot numbers in result order.
    pub fn decode(encoded: u32) ?Sums {
        var sums: Sums = .{};
        var pending = encoded;
        var used: regs.Mask = 0;
        while (pending != 0) : (pending >>= 4) {
            const next = pending & 0xf;
            if (next == 0 or next > regs.bank_size) return null;
            const access: regs.Access = .{ .slot = @intCast(regs.bank_size + next - 1), .write = false };
            if (used & access.bit() != 0) return null;
            used |= access.bit();
            sums.slots[sums.count] = access;
            sums.count += 1;
        }
        return sums;
    }

    pub fn needsLocal(self: Sums, lanes: usize) bool {
        return self.count != 0 and lanes > unroll_limit;
    }

    pub fn canFoldStores(self: Sums, lanes: usize, instructions: []const Instruction, branches: usize) bool {
        if (self.count == 0 or lanes <= unroll_limit or branches != 0) return false;
        var writes: [regs.bank_size]usize = @splat(0);
        for (instructions) |ins| {
            if (ins == .register and ins.register.write and ins.register.bank() == .f64)
                writes[ins.register.slot - regs.bank_size] += 1;
        }
        for (self.slots[0..self.count]) |slot| {
            if (writes[slot.slot - regs.bank_size] != 1) return false;
        }
        return true;
    }

    pub fn foldStore(self: Sums, w: *Writer, access: regs.Access, value: u16, first: usize, vector: bool) void {
        for (self.slots[0..self.count], first..) |slot, acc| {
            if (slot.slot != access.slot) continue;
            w.reference(.local_get, acc);
            for (0..@as(usize, if (vector) 2 else 1)) |lane| {
                w.reference(.local_get, value);
                if (vector) {
                    ops.simd(w, .f64x2_extract_lane);
                    w.byte(@intCast(lane));
                }
                w.op(.f64_add);
            }
            w.reference(.local_set, acc);
            return;
        }
    }

    pub fn emit(self: Sums, w: *Writer, banks: regs.Banks, stride: usize, lanes: usize, row: usize, acc: usize) error{NotLowerable}!void {
        for (self.slots[0..self.count]) |slot| {
            if (w.buffer.len - w.len < 128) return error.NotLowerable;
            const offset = slot.offset(stride, banks);
            w.f64Constant(0);
            if (lanes <= unroll_limit) {
                for (0..lanes) |lane| {
                    w.op(.i32_const);
                    w.byte(0);
                    addCell(w, offset + lane * 8);
                }
            } else {
                w.reference(.local_set, acc);
                w.op(.i32_const);
                w.byte(0);
                w.reference(.local_set, row);
                w.emptyBlock(.loop);
                w.reference(.local_get, acc);
                w.reference(.local_get, row);
                addCell(w, offset);
                w.reference(.local_set, acc);
                w.reference(.local_get, row);
                w.i32Constant(8);
                w.op(.i32_add);
                w.reference(.local_tee, row);
                w.i32Constant(@intCast(lanes * 8));
                w.op(.i32_lt_u);
                w.reference(.br_if, 0);
                w.op(.end);
                w.reference(.local_get, acc);
            }
        }
    }
};

fn addCell(w: *Writer, offset: usize) void {
    w.op(.f64_load);
    ops.memarg(w, 3, offset);
    w.op(.f64_add);
}
