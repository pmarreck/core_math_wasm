$1 $4 repeat
  0 swap $0 $0 $0 matmul drop
  -1 $2 $0 $0 $0 matmul drop
  -1
end

$3 $1 dot $5 fadd
fdup f.
fdup log32 fswap
$6 fdup fmul fswap fdiv
fadd -0.5 fmul exp32 f.
