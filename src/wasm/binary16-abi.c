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
CORE_MATH_BINARY16_UNARY(cr_acoshf16)
CORE_MATH_BINARY16_UNARY(cr_asinhf16)
CORE_MATH_BINARY16_UNARY(cr_atanhf16)
CORE_MATH_BINARY16_UNARY(cr_coshf16)
CORE_MATH_BINARY16_UNARY(cr_sinhf16)
CORE_MATH_BINARY16_UNARY(cr_tanhf16)
CORE_MATH_BINARY16_UNARY(cr_sinpif16)
CORE_MATH_BINARY16_UNARY(cr_cospif16)
CORE_MATH_BINARY16_UNARY(cr_tanpif16)
CORE_MATH_BINARY16_UNARY(cr_asinpif16)
CORE_MATH_BINARY16_UNARY(cr_acospif16)
CORE_MATH_BINARY16_UNARY(cr_atanpif16)
CORE_MATH_BINARY16_UNARY(cr_exp10f16)
CORE_MATH_BINARY16_UNARY(cr_exp2m1f16)
CORE_MATH_BINARY16_UNARY(cr_exp10m1f16)
CORE_MATH_BINARY16_UNARY(cr_log2p1f16)
CORE_MATH_BINARY16_UNARY(cr_log10p1f16)
CORE_MATH_BINARY16_UNARY(cr_erff16)
CORE_MATH_BINARY16_UNARY(cr_erfcf16)
CORE_MATH_BINARY16_UNARY(cr_lgammaf16)
CORE_MATH_BINARY16_UNARY(cr_tgammaf16)

#define CORE_MATH_BINARY16_BINARY(name) \
  extern __fp16 coremath_##name(__fp16, __fp16); \
  uint32_t name(uint32_t left, uint32_t right) { \
    const Binary16 a = {.bits = (uint16_t)left}, b = {.bits = (uint16_t)right}; \
    const Binary16 result = {.value = coremath_##name(a.value, b.value)}; \
    return result.bits; \
  }

CORE_MATH_BINARY16_BINARY(cr_hypotf16)
CORE_MATH_BINARY16_BINARY(cr_powf16)
CORE_MATH_BINARY16_BINARY(cr_atan2f16)
CORE_MATH_BINARY16_BINARY(cr_atan2pif16)
CORE_MATH_BINARY16_BINARY(cr_compoundf16)

extern void coremath_cr_sincosf16(__fp16, __fp16 *, __fp16 *);

void cr_sincosf16(uint32_t bits, uint16_t *sine, uint16_t *cosine) {
  const Binary16 input = {.bits = (uint16_t)bits};
  Binary16 s, c;
  coremath_cr_sincosf16(input.value, &s.value, &c.value);
  *sine = s.bits;
  *cosine = c.bits;
}
