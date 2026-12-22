import { Readable } from 'node:stream';

// Traduz Request/Response (Neon Functions) para o handler (req, res) da Central v3.2.
// Cobre só o que o runtime usa: setHeader, statusCode, headersSent e end.
export function toFetchHandler(handler, { clientIpHeader = '' } = {}) {
  const ipHeader = clientIpHeader.trim().toLowerCase();

  return async function fetchHandler(request) {
    const url = new URL(request.url);
    const req = request.body ? Readable.fromWeb(request.body) : Readable.from([]);
    req.method = request.method;
    req.url = url.pathname + url.search;
    req.headers = Object.fromEntries(request.headers);
    // Host vem da URL recebida pela plataforma, e não de um cabeçalho ausente.
    req.headers.host ||= url.host;
    // Sem cabeçalho confiável configurado, o IP fica desconhecido; nunca é presumido.
    const remoteAddress = ipHeader ? String(req.headers[ipHeader] || '').split(',')[0].trim() : '';
    Object.defineProperty(req, 'socket', { value: { remoteAddress } });

    return new Promise((resolve, reject) => {
      const headers = new Headers();
      const res = {
        statusCode: 200,
        headersSent: false,
        setHeader(name, value) {
          headers.delete(name);
          for (const item of Array.isArray(value) ? value : [value]) headers.append(name, String(item));
        },
        end(body) {
          if (res.headersSent) return;
          res.headersSent = true;
          const empty = request.method === 'HEAD' || res.statusCode === 204 || res.statusCode === 304;
          resolve(new Response(empty ? null : body ?? null, { status: res.statusCode, headers }));
        }
      };
      handler(req, res).then(() => {
        if (!res.headersSent) reject(new Error('Handler terminou sem resposta.'));
      }, reject);
    });
  };
}
