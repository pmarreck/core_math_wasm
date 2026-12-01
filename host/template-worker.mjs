import {parentPort, workerData} from 'node:worker_threads';
import {Batch} from './batch.mjs';

const client = new Batch(workerData.module);
const program = client.installTemplate(new Uint8Array(workerData.template));

parentPort.on('message', ({jobs, start}) => {
  const values = [];
  for (let i = 0; i < jobs.length; ++i) {
    try {
      const {args, data, seed, stream, secureSeed} = jobs[i];
      const dataLength = data === undefined ? 0 : client.setData(data);
      client.bind(program, args);
      const emitted = client.run({dataLength, seed, stream, secureSeed});
      values.push({values:emitted, output:client.output()});
    } catch (error) {
      parentPort.postMessage({failure:{index:start + i, message:error.message, code:error.code}});
      return;
    }
  }
  parentPort.postMessage({values}, values.map(result => result.output.buffer));
});

parentPort.postMessage({ready:true});
