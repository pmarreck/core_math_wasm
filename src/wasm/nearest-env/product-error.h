#ifndef CORE_MATH_WASM_PRODUCT_ERROR_H
#define CORE_MATH_WASM_PRODUCT_ERROR_H

#include <stdint.h>

typedef union { double value; uint64_t bits; } cm_double_bits;

/* The operands and product are in [1, 2). At exponent zero, each input
   significand is scaled by 2^-52. The raw input bits already contain the
   significand modulo 2^53 because the biased exponent is odd. Subtract
   modulo 2^53, then sign-extend the exact residual. */
static inline double cm_unit_product_error(double x, double y, double product) {
  const cm_double_bits a = {.value = x}, b = {.value = y}, p = {.value = product};
  const uint64_t low = a.bits * b.bits - (p.bits << 52);
  const union { uint64_t low; int64_t signed_value; } difference = {.low = low << 11};
  return (double)(difference.signed_value >> 11) * 0x1p-104;
}

/* The scaled hypot operands are normal and close to exponent zero.
   'near_square' is the rounded square, or the input to a rounded sqrt.
   Its exponent differs from twice x's by -1, 0, or 1. The exact
   significand difference fits in 53 bits, so conversion and scaling are
   exact. For the square modulo 2^54, bits above the implicit bit disappear
   from the cross term as well as from the high part squared. */
static inline double cm_scaled_square_error(double x, double near_square) {
  const cm_double_bits a = {.value = x}, b = {.value = near_square};
  const uint64_t twice_exp = 2 * (a.bits >> 52);
  const uint64_t shift = (b.bits >> 52) + 1075 - twice_exp;
  const uint64_t significand = a.bits | UINT64_C(0x0010000000000000);
  const uint64_t low = significand * significand - (b.bits << shift);
  const union { uint64_t low; int64_t signed_value; } difference = {.low = low << 10};
  const cm_double_bits scale = {.bits = (twice_exp - 1127) << 52};
  return (double)(difference.signed_value >> 10) * scale.value;
}

#endif
