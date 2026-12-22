import { toFetchHandler } from './fetch-adapter.mjs';

// A interface web é servida pela própria função.
process.env.CJ_SERVE_STATIC_FROM_FUNCTION = 'true';

// Falha fechada: fora do modo production o runtime aceitaria chaves de desenvolvimento.
if (process.env.CJ_ENV !== 'production') throw new Error('CJ_ENV=production é obrigatório.');

// Seleciona o banco dedicado e a role mínima, como no container do Railway.
await import('./bind-runtime.mjs');
const { default: handler } = await import('./runtime/src/server.mjs');

export default { fetch: toFetchHandler(handler, { clientIpHeader: process.env.CJ_CLIENT_IP_HEADER }) };
