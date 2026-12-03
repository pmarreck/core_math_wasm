# Ordered folds over resident registers

Quiet Depths currently sums the five lanes of three result columns in
JavaScript after the Worth wave response. An exact direct Worth fold
taking all 15 values raised the complete sample from 0.909 to 1.067 µs
with one Linux CPU available and from 0.919 to 1.066 µs with twelve.
Each median comes from three fresh Node processes and 384 checked poses.

The requested binary64 fold uses one positive zero accumulator per selected
column. It adds lanes in increasing index order and returns results in the
selected column order. For `[1e20, 1, -1e20, 2, 3]` it returns 5, and five
negative zero lanes produce positive zero. The wave response can run in SIMD
pairs with a scalar tail. The fold keeps the original addition association.

Prototype a reusable Wasm reducer that imports the existing frame memory.
It should read the lanes there and return the three sums in one call.
Measure against the deployed JavaScript fold and the 15-argument Worth
control, including result handling. If the extra Wasm call matters, compare
a frame variant that folds before returning its outputs. Retain exact output
checks on the 384 poses, both edge cases, and lane counts with odd tails.
