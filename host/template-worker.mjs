import {parentPort, workerData} from 'node:worker_threads';
import {Batch} from './batch.mjs';

const client = new Batch(workerData.module);
const program = client.installTemplate(new Uint8Array(workerData.template));
const tagNumericResults = client.programTypes(program).int === 'i32';

parentPort.on('message', ({jobs, start}) => {
  const values = [];
  const transfers = [];
  for (let i = 0; i < jobs.length; ++i) {
    try {
      const {args, data, seed, stream, secureSeed} = jobs[i];
      const dataLength = data === undefined ? 0 : client.setData(data);
      client.bind(program, args);
      const emitted = client.run({dataLength, seed, stream, secureSeed});
      const output = client.output();
      const dump = emitted.dump;
      const bytes = dump ? {stdout:dump.stdout, stderr:dump.stderr} : client.byteOutput();
      const result = {values:emitted, output, ...bytes};
      if (tagNumericResults) result.kinds = client.resultKinds();
      if (dump) result.dump = dump;
      values.push(result);
      transfers.push(output.buffer);
      if (bytes?.stdout) transfers.push(bytes.stdout.buffer);
      if (bytes?.stderr) transfers.push(bytes.stderr.buffer);
    } catch (error) {
      parentPort.postMessage({failure:{index:start + i, message:error.message, code:error.code}});
      return;
    }
  }
  parentPort.postMessage({values}, transfers);
});

parentPort.postMessage({ready:true});
