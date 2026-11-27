import * as https from 'node:https';
import * as http from 'node:http';
import { constants as cryptoConstants } from 'node:crypto';

export interface RawHttpResponse {
  status: number;
  body: string;
}

/**
 * POSTs JSON and returns the raw reply. node:https rather than fetch for the same reason as the
 * ICL tracking adapter: Xpresion hosts are older IIS servers whose TLS renegotiation OpenSSL 3
 * refuses by default, and SSL_OP_LEGACY_SERVER_CONNECT is what curl tolerates implicitly.
 */
export function postJson(
  targetUrl: string,
  payload: unknown,
  timeoutMs: number,
): Promise<RawHttpResponse> {
  const url = new URL(targetUrl);
  const body = JSON.stringify(payload);
  const isHttps = url.protocol === 'https:';
  const client = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    const req = client.request(
      {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: timeoutMs,
        ...(isHttps
          ? { secureOptions: cryptoConstants.SSL_OP_LEGACY_SERVER_CONNECT }
          : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}
