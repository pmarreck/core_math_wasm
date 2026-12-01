#include <stdint.h>

typedef union { __fp16 value; uint16_t bits; } Binary16;

#define CORE_MATH_BINARY16_UNARY(name) \
  extern __fp16 coremath_##name(__fp16); \
  uint32_t name(uint32_t bits) { \
    const Binary16 input = {.bits = (uint16_t)bits}; \
    const Binary16 result = {.value = coremath_##name(input.value)}; \
    return result.bits; \
  }

CORE_MATH_BINARY16_UNARY(cr_sqrtf16)
CORE_MATH_BINARY16_UNARY(cr_sinf16)
CORE_MATH_BINARY16_UNARY(cr_cosf16)
CORE_MATH_BINARY16_UNARY(cr_tanf16)
CORE_MATH_BINARY16_UNARY(cr_asinf16)
CORE_MATH_BINARY16_UNARY(cr_acosf16)
CORE_MATH_BINARY16_UNARY(cr_atanf16)
CORE_MATH_BINARY16_UNARY(cr_expf16)
CORE_MATH_BINARY16_UNARY(cr_logf16)
CORE_MATH_BINARY16_UNARY(cr_cbrtf16)
CORE_MATH_BINARY16_UNARY(cr_rsqrtf16)
CORE_MATH_BINARY16_UNARY(cr_exp2f16)
CORE_MATH_BINARY16_UNARY(cr_expm1f16)
CORE_MATH_BINARY16_UNARY(cr_log1pf16)
CORE_MATH_BINARY16_UNARY(cr_log2f16)
CORE_MATH_BINARY16_UNARY(cr_log10f16)

#define CORE_MATH_BINARY16_BINARY(name) \
  extern __fp16 coremath_##name(__fp16, __fp16); \
  uint32_t name(uint32_t left, uint32_t right) { \
    const Binary16 a = {.bits = (uint16_t)left}, b = {.bits = (uint16_t)right}; \
    const Binary16 result = {.value = coremath_##name(a.value, b.value)}; \
    return result.bits; \
  }

CORE_MATH_BINARY16_BINARY(cr_hypotf16)
CORE_MATH_BINARY16_BINARY(cr_powf16)
