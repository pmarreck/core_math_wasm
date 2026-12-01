#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include "product-error.h"

#include CORE_MATH_EXP_SOURCE

static uint64_t next_word(uint64_t *state) {
  *state ^= *state << 13;
  *state ^= *state >> 7;
  *state ^= *state << 17;
  return *state;
}

static void equal_bits(double actual, double expected) {
  const cm_double_bits a = {.value = actual}, b = {.value = expected};
  if (a.bits != b.bits) {
    fprintf(stderr, "Product residual differs from native FMA: %a vs %a\n", actual, expected);
    exit(1);
  }
}

static void check_square(double a, double b) {
  const double a2 = a*a, b2 = b*b, sum = a2+b2, root = sqrt(sum);
  equal_bits(cm_scaled_square_error(a,a2),fma(a,a,-a2));
  equal_bits(cm_scaled_square_error(b,b2),fma(b,b,-b2));
  equal_bits(cm_scaled_square_error(root,sum),fma(root,root,-sum));
}

int main(void) {
  for (int i=0; i<64; ++i) for (int j=0; j<64; ++j) {
    const double a=t0[i][1], b=t1[j][1], product=a*b;
    if (!(1.0<=a && a<2.0 && 1.0<=b && b<2.0 && 1.0<=product && product<2.0)) {
      fputs("Pinned exp table violates the normalized product range\n",stderr);
      return 1;
    }
    equal_bits(cm_unit_product_error(a,b,product),fma(a,b,-product));
  }
  const double edges[] = {1.0,0x1.0000000000001p0,0x1.6a09e667f3bccp0,
    0x1.6a09e667f3bcdp0,0x1.6a09e667f3bcep0,0x1.fffffffffffffp0};
  for (size_t i=0; i<sizeof edges/sizeof *edges; ++i)
    for (size_t j=0; j<sizeof edges/sizeof *edges; ++j)
      for (int e=-28; e<=0; ++e) check_square(edges[i],ldexp(edges[j],e));
  uint64_t state = UINT64_C(0x36d5a2787a4db6fd);
  for (int i=0; i<262144; ++i) {
    const cm_double_bits a = {.bits=(next_word(&state)&UINT64_C(0x000fffffffffffff))|(UINT64_C(1023)<<52)};
    const uint64_t second = next_word(&state), exponent = 1023-((second>>52)%29);
    const cm_double_bits b = {.bits=(second&UINT64_C(0x000fffffffffffff))|(exponent<<52)};
    check_square(a.value,b.value);
  }
  puts("Normalized exp table products and scaled hypot square residuals matched native FMA");
  return 0;
}
