# Original batching proposal

The original kickoff proposal is preserved in [Git history](https://github.com/pmarreck/core_math_wasm/blob/07aa7f8f638f4bbf04e4440aa64d997af717ec56/docs/batching-proposal.md).

The [batching runtime reference](batch-runtime.md) documents what ships, including
typed positional parameters, reusable handles, worker templates, execution
limits, matrices, and deterministic random streams. See [project intent](../INTENT.md#open-design-choices)
for open numeric and runtime choices, and [benchmark results](boundary-benchmark.md)
for the measured costs of compilation, binding, execution, and worker scheduling.
