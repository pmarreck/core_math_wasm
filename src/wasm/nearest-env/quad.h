#ifndef CORE_MATH_WASM_BINARY128_H
#define CORE_MATH_WASM_BINARY128_H

#include <stdint.h>
#include "fenv.h"

_Static_assert(__LDBL_MANT_DIG__ == 113 && sizeof(long double) == 16,
               "The Wasm carrier must use IEEE binary128.");

/* Preserve the rounding selectors used by the pinned integer algorithms.
   A Wasm instance has nearest-even rounding and no floating status register. */
#define CM_QUAD_ROUND_NEAREST 0
#define CM_QUAD_ROUND_DOWN 0x2000
#define CM_QUAD_ROUND_UP 0x4000
#define CM_QUAD_ROUND_TOWARD_ZERO 0x6000
#define CM_QUAD_ROUND_MASK 0x6000
#define FE_OVERFLOW 32

static inline unsigned cm_quad_rounding_status(void) { return CM_QUAD_ROUND_NEAREST; }
static inline void cm_quad_ignore_status(unsigned flags) { (void) flags; }

typedef union {
  long double value;
  uint64_t limbs[2];
} cm_quad_cell;

#define CM_QUAD_UNARY(symbol, compute) \
  void symbol(uint64_t low, uint64_t high, uint64_t out[2]) { \
    const cm_quad_cell input = {.limbs = {low, high}}; \
    const cm_quad_cell result = {.value = compute(input.value)}; \
    out[0] = result.limbs[0]; \
    out[1] = result.limbs[1]; \
  }

#define CM_QUAD_BINARY(symbol, compute) \
  void symbol(uint64_t a_low, uint64_t a_high, uint64_t b_low, uint64_t b_high, uint64_t out[2]) { \
    const cm_quad_cell a = {.limbs = {a_low, a_high}}; \
    const cm_quad_cell b = {.limbs = {b_low, b_high}}; \
    const cm_quad_cell result = {.value = compute(a.value, b.value)}; \
    out[0] = result.limbs[0]; \
    out[1] = result.limbs[1]; \
  }

#endif
