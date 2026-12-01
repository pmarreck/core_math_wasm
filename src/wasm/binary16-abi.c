#include <stdint.h>

typedef union { __fp16 value; uint16_t bits; } Binary16;

extern __fp16 coremath_sqrtf16(__fp16);

uint32_t cr_sqrtf16(uint32_t bits) {
  const Binary16 input = {.bits = (uint16_t)bits};
  const Binary16 result = {.value = coremath_sqrtf16(input.value)};
  return result.bits;
}
