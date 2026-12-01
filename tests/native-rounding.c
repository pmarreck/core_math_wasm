/* Native reference, built from the pinned C kernels with dynamic rounding. */
#include <fenv.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define KERNEL(symbol) extern float symbol(float);
#include "kernels.h"
#undef KERNEL

static const struct { const char *name; float (*call)(float); } kernels[] = {
#define KERNEL(symbol) {#symbol, symbol},
#include "kernels.h"
#undef KERNEL
};

static const struct { const char *name; int direction; } modes[] = {
  {"nearest_even", FE_TONEAREST},
  {"downward", FE_DOWNWARD},
  {"upward", FE_UPWARD},
  {"toward_zero", FE_TOWARDZERO},
};

int main(int argc, char **argv) {
  if (argc != 3) {
    fputs("Usage: core-math-native-reference MODE SYMBOL < input.f32le > output.f32le\n", stderr);
    return 2;
  }
  float (*kernel)(float) = NULL;
  for (size_t i = 0; i < sizeof(kernels) / sizeof(kernels[0]); ++i)
    if (!strcmp(argv[2], kernels[i].name)) kernel = kernels[i].call;
  size_t mode = 0;
  while (mode < sizeof(modes) / sizeof(modes[0]) && strcmp(argv[1], modes[mode].name)) ++mode;
  if (!kernel || mode == sizeof(modes) / sizeof(modes[0]) ||
      fesetround(modes[mode].direction) || fegetround() != modes[mode].direction) {
    fputs("Unknown kernel or unsupported rounding mode\n", stderr);
    return 2;
  }

  _Static_assert(sizeof(float) == sizeof(uint32_t), "requires binary32 float");
  unsigned char bytes[4];
  size_t count;
  while ((count = fread(bytes, 1, sizeof(bytes), stdin)) == sizeof(bytes)) {
    uint32_t bits = (uint32_t)bytes[0] | (uint32_t)bytes[1] << 8 |
      (uint32_t)bytes[2] << 16 | (uint32_t)bytes[3] << 24;
    float value;
    memcpy(&value, &bits, sizeof(bits));
    value = kernel(value);
    memcpy(&bits, &value, sizeof(bits));
    for (size_t i = 0; i < sizeof(bytes); ++i) bytes[i] = (unsigned char)(bits >> (8 * i));
    if (fwrite(bytes, 1, sizeof(bytes), stdout) != sizeof(bytes)) return 1;
  }
  if (count || ferror(stdin) || fflush(stdout)) return 1;
  return 0;
}
