#ifndef CORE_MATH_WASM_NEAREST_FENV_H
#define CORE_MATH_WASM_NEAREST_FENV_H

/* Wasm uses round-to-nearest and has no IEEE status flags. The native
   reference does not include this header. */
#define FE_TONEAREST 0
#define FE_DOWNWARD 1
#define FE_UPWARD 2
#define FE_TOWARDZERO 3
#define FE_INVALID 1
#define FE_DIVBYZERO 4
#define FE_INEXACT 8
#define FE_UNDERFLOW 16
#define FE_OVERFLOW 32
#define FE_ALL_EXCEPT 63

typedef unsigned fexcept_t;

#ifdef CORE_MATH_WASM_DYNAMIC_ROUNDING
extern unsigned cm_fegetround(void);
static inline int fegetround(void) { return (int)cm_fegetround(); }
#else
static inline int fegetround(void) { return FE_TONEAREST; }
#endif

static inline int fegetexceptflag(fexcept_t *flag, int exceptions) {
  (void) exceptions;
  *flag = 0;
  return 0;
}

static inline int fesetexceptflag(const fexcept_t *flag, int exceptions) {
  (void) flag;
  (void) exceptions;
  return 0;
}

static inline int feraiseexcept(int exceptions) {
  (void) exceptions;
  return 0;
}

#endif
