import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

const MIN_COMPRESS_BYTES = 1024;
const COMPRESSIBLE_RE =
  /^(?:text\/|application\/(?:json|javascript|ecmascript|xml|manifest\+json)|image\/svg\+xml)|\+(?:json|xml)\b/i;

function selectEncoding(acceptEncodingHeader: string | string[] | undefined): 'br' | 'gzip' | null {
  if (!acceptEncodingHeader) return null;
  const raw = Array.isArray(acceptEncodingHeader)
    ? acceptEncodingHeader.join(',')
    : acceptEncodingHeader;
  const lower = raw.toLowerCase();
  if (lower.includes('br')) return 'br';
  if (lower.includes('gzip')) return 'gzip';
  return null;
}

function isCompressible(res: Response): boolean {
  if (res.statusCode === 204 || res.statusCode === 304 || res.statusCode === 206) return false;
  if (res.getHeader('Content-Encoding')) return false;
  const cc = String(res.getHeader('Cache-Control') || '').toLowerCase();
  if (cc.includes('no-transform')) return false;
  const ct = String(res.getHeader('Content-Type') || '');
  return COMPRESSIBLE_RE.test(ct);
}

function appendVaryAcceptEncoding(res: Response): void {
  const existing = res.getHeader('Vary');
  if (!existing) {
    res.setHeader('Vary', 'Accept-Encoding');
    return;
  }
  const str = Array.isArray(existing) ? existing.join(', ') : String(existing);
  if (!str.toLowerCase().includes('accept-encoding')) {
    res.setHeader('Vary', `${str}, Accept-Encoding`);
  }
}

export function createCompressionMiddleware(thresholdBytes = MIN_COMPRESS_BYTES) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const encoding = req.method === 'HEAD' ? null : selectEncoding(req.headers['accept-encoding']);
    if (!encoding) {
      next();
      return;
    }

    const origWrite = res.write.bind(res) as Response['write'];
    const origEnd = res.end.bind(res) as Response['end'];

    let mode: 'undecided' | 'passthrough' | 'stream' = 'undecided';
    let compressor: zlib.BrotliCompress | zlib.Gzip | null = null;
    let streamEnded = false;

    const startStreamCompression = () => {
      mode = 'stream';
      appendVaryAcceptEncoding(res);
      res.setHeader('Content-Encoding', encoding);
      res.removeHeader('Content-Length');
      compressor =
        encoding === 'br'
          ? zlib.createBrotliCompress({
              params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
            })
          : zlib.createGzip();

      compressor.on('data', (chunk: Buffer) => {
        origWrite(chunk);
      });
      compressor.on('end', () => {
        if (!streamEnded) {
          streamEnded = true;
          origEnd();
        }
      });
      compressor.on('error', () => {
        if (!streamEnded) {
          streamEnded = true;
          origEnd();
        }
      });
      compressor.on('drain', () => {
        res.emit('drain');
      });
    };

    res.write = function (
      chunk: unknown,
      encodingOrCb?: BufferEncoding | ((err?: Error | null) => void),
      cb?: (err?: Error | null) => void
    ): boolean {
      if (mode === 'undecided') {
        const lenHeader = Number(res.getHeader('Content-Length'));
        const knownSmall = Number.isFinite(lenHeader) && lenHeader > 0 && lenHeader < thresholdBytes;
        if (res.headersSent || knownSmall || !isCompressible(res)) {
          mode = 'passthrough';
        } else {
          startStreamCompression();
        }
      }

      if (mode === 'passthrough' || !compressor) {
        return origWrite(
          chunk as Parameters<Response['write']>[0],
          encodingOrCb as BufferEncoding,
          cb
        );
      }

      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : typeof chunk === 'string'
          ? Buffer.from(chunk, typeof encodingOrCb === 'string' ? encodingOrCb : 'utf8')
          : Buffer.from(chunk as Uint8Array);
      const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;
      return compressor.write(buf, callback);
    } as Response['write'];

    res.end = function (
      chunk?: unknown,
      encodingOrCb?: BufferEncoding | (() => void),
      cb?: () => void
    ): Response {
      const callback = typeof chunk === 'function' ? (chunk as () => void) : typeof encodingOrCb === 'function' ? encodingOrCb : cb;
      const strEncoding = typeof encodingOrCb === 'string' ? encodingOrCb : 'utf8';

      if (mode === 'stream' && compressor) {
        if (callback) {
          compressor.once('end', callback);
        }
        if (chunk !== undefined && typeof chunk !== 'function') {
          const buf = Buffer.isBuffer(chunk)
            ? chunk
            : typeof chunk === 'string'
              ? Buffer.from(chunk, strEncoding)
              : Buffer.from(chunk as Uint8Array);
          compressor.end(buf);
        } else {
          compressor.end();
        }
        return res;
      }

      if (mode === 'passthrough' || res.headersSent || !chunk || typeof chunk === 'function') {
        return origEnd(
          chunk as Parameters<Response['end']>[0],
          encodingOrCb as BufferEncoding,
          cb
        );
      }

      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : typeof chunk === 'string'
          ? Buffer.from(chunk, strEncoding)
          : Buffer.from(chunk as Uint8Array);

      if (buf.length < thresholdBytes || !isCompressible(res)) {
        return origEnd(buf, callback);
      }

      appendVaryAcceptEncoding(res);
      res.setHeader('Content-Encoding', encoding);

      const done = (err: Error | null, compressed: Buffer) => {
        if (err) {
          res.removeHeader('Content-Encoding');
          res.setHeader('Content-Length', buf.length);
          origEnd(buf, callback);
          return;
        }
        res.setHeader('Content-Length', compressed.length);
        origEnd(compressed, callback);
      };

      if (encoding === 'br') {
        zlib.brotliCompress(
          buf,
          { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } },
          done
        );
      } else {
        zlib.gzip(buf, done);
      }
      return res;
    } as Response['end'];

    next();
  };
}
