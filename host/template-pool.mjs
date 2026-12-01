import {Worker} from 'node:worker_threads';
import {Batch} from './batch.mjs';

class Endpoint {
  #worker;
  #pending;
  #failure;
  ready;

  constructor(workerData) {
    this.#worker = new Worker(new URL('./template-worker.mjs', import.meta.url), {workerData});
    this.#worker.on('message', reply => {
      const pending = this.#pending;
      this.#pending = undefined;
      pending?.resolve(reply);
    });
    this.#worker.on('messageerror', error => this.#fail(error));
    this.#worker.on('error', error => this.#fail(error));
    this.#worker.on('exit', code => this.#fail(new Error(`Template worker exited (${code})`)));
    this.ready = this.#wait();
  }

  #fail(error) {
    this.#failure ??= error;
    this.#pending?.reject(error);
    this.#pending = undefined;
  }

  #wait() {
    return new Promise((resolve, reject) => { this.#pending = {resolve, reject}; });
  }

  async run(jobs, start) {
    if (this.#failure) throw this.#failure;
    const reply = this.#wait();
    try {
      this.#worker.postMessage({jobs, start});
    } catch (error) {
      this.#pending.reject(error);
      this.#pending = undefined;
    }
    return reply;
  }

  close() {
    return this.#worker.terminate();
  }
}

export class TemplateJobError extends Error {
  constructor(jobIndex, message, code) {
    super(`Template job ${jobIndex}: ${message}`);
    this.name = 'TemplateJobError';
    this.jobIndex = jobIndex;
    this.code = code;
  }
}

const poolKey = Symbol();

/** Execute one compiled positional program over independent jobs in Node workers. */
export class TemplatePool {
  #endpoints;
  #active;
  #closing;

  constructor(key, endpoints) {
    if (key !== poolKey) throw new TypeError('Use TemplatePool.create()');
    this.#endpoints = endpoints;
  }

  static async create(module, source, schema = [], {workers = 1} = {}) {
    if (!Number.isInteger(workers) || workers < 1 || workers > 32) {
      throw new RangeError('expected 1–32 template workers');
    }
    const compiler = new Batch(module);
    const program = compiler.compile(source, schema);
    const bytes = compiler.exportTemplate(program);
    compiler.release(program);
    const template = new SharedArrayBuffer(bytes.length);
    new Uint8Array(template).set(bytes);

    const endpoints = [];
    try {
      for (let i = 0; i < workers; ++i) endpoints.push(new Endpoint({module, template}));
      await Promise.all(endpoints.map(endpoint => endpoint.ready));
      return new TemplatePool(poolKey, endpoints);
    } catch (error) {
      await Promise.allSettled(endpoints.flatMap(endpoint => [endpoint.ready, endpoint.close()]));
      throw error;
    }
  }

  async run(jobs) {
    if (this.#closing) throw new Error('Template pool is closed');
    if (this.#active) throw new Error('Template pool is already running jobs');
    if (!Array.isArray(jobs) || jobs.length > 256) throw new RangeError('expected an array of 0–256 jobs');
    if (jobs.length === 0) return [];
    this.#active = this.#dispatch(jobs);
    try {
      return await this.#active;
    } finally {
      this.#active = undefined;
    }
  }

  async #dispatch(jobs) {
    const workers = Math.min(jobs.length, this.#endpoints.length);
    const requests = this.#endpoints.slice(0, workers).map((endpoint, i) => {
      const start = Math.floor(i * jobs.length / workers);
      const end = Math.floor((i + 1) * jobs.length / workers);
      return endpoint.run(jobs.slice(start, end), start);
    });
    const replies = await Promise.allSettled(requests);
    const results = [];
    for (const reply of replies) {
      if (reply.status === 'rejected') throw reply.reason;
      const {failure, values} = reply.value;
      if (failure) throw new TemplateJobError(failure.index, failure.message, failure.code);
      results.push(...values);
    }
    return results;
  }

  close() {
    this.#closing ??= this.#stop();
    return this.#closing;
  }

  async #stop() {
    if (this.#active) await Promise.allSettled([this.#active]);
    await Promise.all(this.#endpoints.map(endpoint => endpoint.close()));
  }
}
