import http from 'node:http';
import { PassThrough } from 'node:stream';
import type { Express } from 'express';

export interface InjectedResponse {
  status: number;
  headers: Record<string, string>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Supertest-compatible dynamic test response payload
  body: any;
  rawBody: Buffer;
}

class MockSocket extends PassThrough {
  remoteAddress = '127.0.0.1';
  remotePort = 12345;
  encrypted = false;
  setTimeout() {
    return this;
  }
  setNoDelay() {
    return this;
  }
  setKeepAlive() {
    return this;
  }
  cork() {}
  uncork() {}
}

export class InjectBuilder {
  private readonly app: Express;
  private readonly method: string;
  private readonly url: string;
  private readonly headers: Record<string, string> = {};
  private jsonBody: unknown = undefined;
  private fields: Record<string, string> = {};
  private filePart: { fieldName: string; buffer: Buffer; filename: string } | null = null;
  private expectedStatus: number | null = null;

  constructor(app: Express, method: string, url: string) {
    this.app = app;
    this.method = method.toUpperCase();
    this.url = url;
  }

  set(name: string, value: string): this {
    this.headers[name.toLowerCase()] = value;
    return this;
  }

  send(body: unknown): this {
    this.jsonBody = body;
    return this;
  }

  field(name: string, value: string): this {
    this.fields[name] = value;
    return this;
  }

  attach(fieldName: string, buffer: Buffer, filename: string): this {
    this.filePart = { fieldName, buffer, filename };
    return this;
  }

  expect(status: number): Promise<InjectedResponse> {
    this.expectedStatus = status;
    return this.execute();
  }

  then<TResult1 = InjectedResponse, TResult2 = never>(
    onfulfilled?: ((value: InjectedResponse) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<InjectedResponse> {
    let payloadBuf = Buffer.alloc(0);
    const reqHeaders: Record<string, string> = { ...this.headers };

    if (this.filePart || Object.keys(this.fields).length > 0) {
      const boundary = '----OfferTrustTestBoundary7d9f2a1c';
      const chunks: Buffer[] = [];
      for (const [k, v] of Object.entries(this.fields)) {
        chunks.push(
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
            'utf8'
          )
        );
      }
      if (this.filePart) {
        chunks.push(
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="${this.filePart.fieldName}"; filename="${this.filePart.filename}"\r\nContent-Type: application/pdf\r\n\r\n`,
            'utf8'
          )
        );
        chunks.push(this.filePart.buffer);
        chunks.push(Buffer.from('\r\n', 'utf8'));
      }
      chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
      payloadBuf = Buffer.concat(chunks);
      reqHeaders['content-type'] = `multipart/form-data; boundary=${boundary}`;
      reqHeaders['content-length'] = String(payloadBuf.length);
    } else if (this.jsonBody !== undefined) {
      payloadBuf = Buffer.from(JSON.stringify(this.jsonBody), 'utf8');
      reqHeaders['content-type'] = 'application/json';
      reqHeaders['content-length'] = String(payloadBuf.length);
    }

    const sock = new MockSocket();
    const req = new http.IncomingMessage(sock as unknown as import('node:net').Socket);
    req.method = this.method;
    req.url = this.url;
    req.headers = reqHeaders;
    if (payloadBuf.length > 0) {
      req.push(payloadBuf);
    }
    req.complete = true;
    req.push(null);

    const res = new http.ServerResponse(req);
    const outChunks: Buffer[] = [];
    const outSock = new MockSocket();
    outSock.on('data', (chunk: Buffer) => outChunks.push(Buffer.from(chunk)));
    res.assignSocket(outSock as unknown as import('node:net').Socket);

    const result = await new Promise<InjectedResponse>((resolve, reject) => {
      res.on('finish', () => {
        const wire = Buffer.concat(outChunks);
        const sep = Buffer.from('\r\n\r\n');
        const idx = wire.indexOf(sep);
        const rawBody = idx >= 0 ? wire.subarray(idx + 4) : wire;

        const resHeaders: Record<string, string> = {};
        const rawHeaders = res.getHeaders();
        for (const [k, v] of Object.entries(rawHeaders)) {
          if (v !== undefined) {
            resHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
          }
        }

        const contentType = resHeaders['content-type'] || '';
        let parsedBody: unknown = rawBody;
        if (contentType.includes('application/json') && rawBody.length > 0) {
          try {
            parsedBody = JSON.parse(rawBody.toString('utf8'));
          } catch {
            parsedBody = rawBody.toString('utf8');
          }
        }

        resolve({
          status: res.statusCode,
          headers: resHeaders,
          body: parsedBody,
          rawBody,
        });
      });

      (this.app as unknown as (req: http.IncomingMessage, res: http.ServerResponse, next: (err?: unknown) => void) => void)(
        req,
        res,
        (err?: unknown) => {
          if (err) reject(err);
        }
      );
    });

    if (this.expectedStatus !== null && result.status !== this.expectedStatus) {
      throw new Error(
        `Expected HTTP ${this.expectedStatus} on ${this.method} ${this.url}, got ${result.status}: ${
          Buffer.isBuffer(result.body) ? `<binary ${result.body.length}b>` : JSON.stringify(result.body)
        }`
      );
    }

    return result;
  }
}

export function inject(app: Express) {
  return {
    get: (url: string) => new InjectBuilder(app, 'GET', url),
    post: (url: string) => new InjectBuilder(app, 'POST', url),
    patch: (url: string) => new InjectBuilder(app, 'PATCH', url),
    delete: (url: string) => new InjectBuilder(app, 'DELETE', url),
  };
}
