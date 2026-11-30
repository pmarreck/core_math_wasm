// The timed loops are also exercised with independently counted callees.
export function runScalar(scalar,n,repetitions) {
  let sum=0;
  for (let r=0;r<repetitions;r++) for (let i=0;i<n;i++) sum+=scalar((i&15)/16);
  return sum;
}

export function runBatch(batch,n,repetitions) {
  let sum=0;
  for (let r=0;r<repetitions;r++) sum+=batch(n);
  return sum;
}
