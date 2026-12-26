import { EventEmitter } from 'node:events';

export class InMemoryPubSub {
  constructor() {
    this.emitter = new EventEmitter();
    this.emitter.setMaxListeners(100);
    this.mode = 'memory';
  }

  async connect() {
    return this;
  }

  async publish(channel, message) {
    const serialized = typeof message === 'string' ? message : JSON.stringify(message);
    this.emitter.emit(channel, serialized);
  }

  async subscribe(channel, handler) {
    const listener = (raw) => {
      try {
        handler(JSON.parse(raw));
      } catch {
        // Ignore malformed messages
      }
    };
    this.emitter.on(channel, listener);
    return () => this.emitter.off(channel, listener);
  }

  async close() {
    this.emitter.removeAllListeners();
  }
}

export class RedisPubSub {
  constructor(redisUrl, createClientFn) {
    this.redisUrl = redisUrl;
    this.createClientFn = createClientFn;
    this.pub = null;
    this.sub = null;
    this.mode = 'redis';
    this.unsubscribers = [];
  }

  async connect() {
    let createClient = this.createClientFn;
    if (!createClient) {
      const redisModule = await import('redis');
      createClient = redisModule.createClient;
    }
    this.pub = createClient({ url: this.redisUrl });
    this.sub = createClient({ url: this.redisUrl });
    this.pub.on('error', (err) => console.error('[redis:pub]', err.message));
    this.sub.on('error', (err) => console.error('[redis:sub]', err.message));
    await Promise.all([this.pub.connect(), this.sub.connect()]);
    return this;
  }

  async publish(channel, message) {
    const serialized = typeof message === 'string' ? message : JSON.stringify(message);
    await this.pub.publish(channel, serialized);
  }

  async subscribe(channel, handler) {
    const listener = (raw) => {
      try {
        handler(JSON.parse(raw));
      } catch {
        // Ignore malformed messages
      }
    };
    await this.sub.subscribe(channel, listener);
    const unsub = async () => {
      await this.sub.unsubscribe(channel, listener);
    };
    this.unsubscribers.push(unsub);
    return unsub;
  }

  async close() {
    await Promise.allSettled([
      this.pub?.quit?.(),
      this.sub?.quit?.(),
    ]);
  }
}

export async function createPubSub(redisUrl) {
  if (!redisUrl) {
    return new InMemoryPubSub().connect();
  }
  try {
    const pubsub = new RedisPubSub(redisUrl);
    await pubsub.connect();
    console.log(`[pubsub] Connected to Redis at ${redisUrl}`);
    return pubsub;
  } catch (err) {
    console.warn(`[pubsub] Redis unavailable (${err.message}), falling back to in-memory pub/sub`);
    return new InMemoryPubSub().connect();
  }
}
