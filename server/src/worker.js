// Entry point on Cloudflare Workers. Everything of substance is in app.js, which the tests run as it is.
import { createHash } from 'node:crypto';
import { createApp } from './app.js';

const app = createApp({ sha256: (text) => createHash('sha256').update(text).digest('hex') });

export default { fetch: (request, env) => app(request, env) };
