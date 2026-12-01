#ifndef CORE_MATH_WASM_NARROW_QUAD_H
#define CORE_MATH_WASM_NARROW_QUAD_H

#include <stdint.h>

typedef void (*cm_quad_unary)(uint64_t, uint64_t, uint64_t[2]);

static inline void cm_widen_and_evaluate(cm_quad_unary kernel, uint64_t mantissa,
                                        uint64_t sign_exponent, uint64_t out[2]) {
    const uint64_t fraction = mantissa & 0x7fffffffffffffffull;
    kernel(fraction << 49, (sign_exponent << 48) | (fraction >> 15), out);
}

/* Normal values have the same exponent range. Each binary80 rounding
   midpoint is on the binary128 grid. Avoid a neighborhood wide enough
   to contain the error bound of the computation. */
static inline int cm_try_narrow_quad(uint64_t low, uint64_t high,
                                     uint64_t margin, uint64_t out[2]) {
    const uint64_t half = 1ull << 48;
    const uint64_t tail = low & ((half << 1) - 1);
    if (tail >= half - margin && tail <= half + margin) return 0;

    const uint64_t leading = 1ull << 63;
    uint64_t mantissa = leading | ((high & 0xffffffffffffull) << 15) | (low >> 49);
    mantissa += tail > half;
    out[0] = mantissa ? mantissa : leading;
    out[1] = (high >> 48) + (mantissa == 0);
    return 1;
}

static inline int cm_try_widened_exp(cm_quad_unary kernel, uint64_t mantissa,
                                     uint64_t sign_exponent, uint64_t out[2]) {
    // |x| < 1024 keeps both exp and exp2 normal for both formats.
    if ((sign_exponent & 0x7fff) >= 16383 + 10) return 0;
    cm_widen_and_evaluate(kernel,mantissa,sign_exponent,out);
    return cm_try_narrow_quad(out[0],out[1],0,out);
}

#endif
