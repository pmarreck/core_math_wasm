import {benchmark} from './benchmark.mjs';

self.onmessage = ({data:{module,points}}) => {
  try {
    self.postMessage(benchmark(module,points));
  } catch (error) {
    self.postMessage({error:error.message});
  }
};
