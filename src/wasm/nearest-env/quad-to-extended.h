#ifndef CORE_MATH_WASM_QUAD_TO_EXTENDED_H
#define CORE_MATH_WASM_QUAD_TO_EXTENDED_H

#include <stdint.h>

_Static_assert(__LDBL_MANT_DIG__ == 113 && sizeof(long double) == 16,
               "A binary128 carrier is required for accurate refinement.");

typedef unsigned __int128 u128;
typedef struct { uint64_t m; uint16_t e; } b80_bits;
typedef union { long double value; u128 bits; } quad_bits;

static const b80_bits zero80 = {0, 0};
static const b80_bits one80 = {0x8000000000000000ull, 0x3fff};
static const b80_bits inf80 = {0x8000000000000000ull, 0x7fff};
static const b80_bits nan80 = {0xc000000000000000ull, 0x7fff};

static inline long double extend80(b80_bits value) {
    const u128 fraction = value.m & 0x7fffffffffffffffull;
    return (quad_bits){.bits = ((u128)value.e << 112) | (fraction << 49)}.value;
}

/* The high term is normal binary128. The residual is the error of rounding
   the high term and only decides an otherwise exact binary80 midpoint. */
static inline b80_bits narrow80(long double high, long double residual, int scale) {
    const u128 bits = (quad_bits){.value = high}.bits;
    const uint16_t sign = bits >> 127 ? 0x8000 : 0;
    if (!(bits << 1)) return (b80_bits){0, sign};
    int exponent = (int)((bits >> 112) & 0x7fff) + scale;
    if (exponent >= 0x7fff) return (b80_bits){inf80.m, sign | inf80.e};
    const int subnormal_shift = exponent < 1 ? 1 - exponent : 0;
    const int distance = 49 + subnormal_shift;
    if (distance > 113) return (b80_bits){0, sign};
    const u128 significant = (bits & (((u128)1 << 112) - 1)) | ((u128)1 << 112);
    const uint64_t mantissa = significant >> distance;
    const u128 midpoint = (u128)1 << (distance - 1);
    const u128 tail = significant & ((midpoint << 1) - 1);
    if (sign) residual = -residual;
    const int up = tail > midpoint ||
        (tail == midpoint && (residual > 0 || (residual == 0 && (mantissa & 1))));
    uint64_t rounded = mantissa + up;
    if (rounded < mantissa) {
        ++exponent;
        rounded = 1ull << 63;
    }
    if (exponent <= 0) exponent = rounded >> 63;
    return (b80_bits){rounded, sign | exponent};
}

static inline b80_bits narrow_sum80(long double a, long double b, int scale) {
    const long double high = a + b;
    const u128 magnitude = ((u128)1 << 127) - 1;
    const int a_larger = (((quad_bits){.value=a}).bits & magnitude) >=
                         (((quad_bits){.value=b}).bits & magnitude);
    const long double residual = a_larger ? b - (high - a) : a - (high - b);
    return narrow80(high,residual,scale);
}

static inline long double add80(long double a, long double b) {
    return extend80(narrow_sum80(a,b,0));
}

static inline long double sub80(long double a, long double b) {
    return add80(a,-b);
}

/* Split binary128 into pieces small enough for all four products to be
   exact in the carrier. The binary80 operands and product residual are
   finite and comfortably inside the binary128 normal range. */
static inline void split_quad(long double value,long double *high,long double *low) {
    const long double spread = (0x1p57L + 1.0L) * value;
    *high = spread + (value - spread);
    *low = value - *high;
}

static inline void product80(long double a,long double b,long double *high,long double *low) {
    const long double product = a * b;
    long double ah, al, bh, bl;
    split_quad(a,&ah,&al);
    split_quad(b,&bh,&bl);
    const long double residual = (((ah*bh - product) + ah*bl) + al*bh) + al*bl;
    *high = extend80(narrow80(product,residual,0));
    *low = (product - *high) + residual;
}

static inline long double mul80(long double a,long double b) {
    long double high, low;
    product80(a,b,&high,&low);
    return high;
}

#endif
