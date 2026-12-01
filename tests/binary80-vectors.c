#include <ctype.h>
#include <float.h>
#include <inttypes.h>
#include <math.h>
#include <mpfr.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef union {
  long double value;
  struct { uint64_t mantissa; uint16_t sign_exponent; } bits;
} Binary80;

_Static_assert(LDBL_MANT_DIG == 64 && sizeof(Binary80) == 16, "requires x87 extended precision");
_Static_assert(__BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__, "requires little-endian x87");
static mpfr_t input, output;
static uint64_t state=0x1cd78caef69395adull;

static uint64_t next(void) {
  state ^= state << 13;
  state ^= state >> 7;
  state ^= state << 17;
  return state;
}

static void emit(Binary80 x) {
  mpfr_set_ld(input, x.value, MPFR_RNDN);
  if (!x.bits.mantissa && x.bits.sign_exponent == 0x8000) {
    mpfr_set_inf(output, -1);
  } else {
    const int inexact=mpfr_rec_sqrt(output,input,MPFR_RNDN);
    if (mpfr_number_p(output) && !mpfr_zero_p(output))
      mpfr_subnormalize(output,inexact,MPFR_RNDN);
  }
  const Binary80 expected={.value=mpfr_get_ld(output,MPFR_RNDN)};
  printf("%04x%016" PRIx64 " %04x%016" PRIx64 "\n",
    x.bits.sign_exponent,x.bits.mantissa,expected.bits.sign_exponent,expected.bits.mantissa);
}

static Binary80 parse(char *input) {
  char *end;
  char *name=input+(*input=='+'||*input=='-');
  Binary80 bits={0};
  if (!strncmp(name,"snan",4) || !strncmp(name,"qnan",4)) {
    bits.bits.mantissa=(*name=='s' ? 0x8000000000000001ull : 0xc000000000000000ull);
    bits.bits.sign_exponent=(*input=='-' ? 0xffff : 0x7fff);
    end=name+4;
  } else {
    bits.value=strtold(input,&end);
    if (input==end) { fprintf(stderr,"Invalid input: %s",input); exit(2); }
  }
  while (isspace((unsigned char)*end)) ++end;
  if (*end && *end!='#') { fprintf(stderr,"Unexpected annotation: %s",end); exit(2); }
  return bits;
}

int main(int argc,char **argv) {
  if (argc!=3 || (strcmp(argv[1],"sample") && strcmp(argv[1],"full"))) return 2;
  const int full=!strcmp(argv[1],"full");
  FILE *f=fopen(argv[2],"r");
  if (!f) { perror(argv[2]); return 2; }
  if (mpfr_set_emin(-16444) || mpfr_set_emax(16384)) return 2;
  mpfr_inits2(64,input,output,(mpfr_ptr)0);
  const int scale[]={-16444,-16442,-16384,-16382,-16380,-4096,-2,2,4096,16380,16382};
  const Binary80 edges[] = {
    {.bits = {0, 0}}, {.bits = {0, 0x8000}},
    {.bits = {1, 0}}, {.bits = {1, 0x8000}},
    {.bits = {0x7fffffffffffffffull, 0}}, {.bits = {0x8000000000000000ull, 1}},
    {.bits = {UINT64_MAX, 0x7ffe}}, {.bits = {0x8000000000000000ull, 0x7fff}},
    {.bits = {0x8000000000000000ull, 0xffff}},
    {.bits = {0x8000000000000001ull, 0x7fff}}, {.bits = {0x8000000000000001ull, 0xffff}},
    {.bits = {0xc000000000000000ull, 0x7fff}}, {.bits = {0xc000000000000000ull, 0xffff}},
    {.value=0.5L}, {.value=1.0L}, {.value=2.0L}, {.value=3.0L}, {.value=4.0L},
  };
  for (size_t i=0;i<sizeof edges/sizeof *edges;++i) emit(edges[i]);
  char line[256];
  size_t rows=0;
  while (fgets(line,sizeof line,f)) {
    char *start=line;
    while (isspace((unsigned char)*start)) ++start;
    if (!*start || *start=='#') continue;
    const size_t index=rows++;
    Binary80 x=parse(start);
    if (!full && index>=128 && index%1021) continue;
    emit(x);
    if (x.value>=0.5L && x.value<2.0L)
      for (size_t i=0;i<sizeof scale/sizeof *scale;++i)
        emit((Binary80){.value=ldexpl(x.value,scale[i])});
  }
  if (!rows || ferror(f) || fclose(f)) return 2;
  for (int i=0;i<(full ? 131072 : 2048);++i) {
    uint64_t mantissa=next(), sign_exponent=next()&0xffff;
    if (i%2==0) sign_exponent &= 0x7fff;
    if (i%8==0) sign_exponent &= 0x8000;
    mantissa=(mantissa&0x7fffffffffffffffull)|((uint64_t)((sign_exponent&0x7fff)!=0)<<63);
    emit((Binary80){.bits={mantissa,sign_exponent}});
  }
  mpfr_clears(input,output,(mpfr_ptr)0);
  mpfr_free_cache();
  return ferror(stdout) ? 2 : 0;
}
