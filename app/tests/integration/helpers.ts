import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp, type AppOptions } from '../../src/app.js';

export const TODAY = '2026-12-15';

export async function makeApp(opts: AppOptions = {}) {
  return buildApp({ today: () => TODAY, loginLimit: { max: 1000, windowMs: 60000 }, ...opts });
}

export const csrfFrom = (body: string) => /name="_csrf" value="([^"]+)"/.exec(body)?.[1] ?? '';

export class Client {
  cookies: Record<string, string> = {};
  csrf = '';
  constructor(public app: FastifyInstance) {}

  private keep(r: LightMyRequestResponse) {
    for (const c of r.cookies as { name: string; value: string; maxAge?: number }[]) {
      if (c.value === '' || c.maxAge === 0) delete this.cookies[c.name];
      else this.cookies[c.name] = c.value;
    }
    const t = csrfFrom(r.body);
    if (t) this.csrf = t;
    return r;
  }

  async get(url: string) {
    return this.keep(await this.app.inject({ method: 'GET', url, cookies: this.cookies }));
  }

  async post(url: string, payload: Record<string, string> = {}, opts: { csrf?: string | null; headers?: Record<string, string> } = {}) {
    const csrf = opts.csrf === undefined ? this.csrf : opts.csrf;
    return this.keep(
      await this.app.inject({
        method: 'POST',
        url,
        cookies: this.cookies,
        headers: opts.headers,
        payload: csrf === null ? payload : { _csrf: csrf, ...payload },
      }),
    );
  }

  async signup(email = `u${Math.random().toString(36).slice(2)}@example.com`, org = 'Acme Supply') {
    await this.get('/signup');
    const r = await this.post('/signup', { org, name: 'Pat Doe', email, password: 'a-long-password' });
    if (r.statusCode !== 303) throw new Error(`signup failed ${r.statusCode}: ${r.body.slice(0, 300)}`);
    await this.get('/app');
    return r;
  }
}
