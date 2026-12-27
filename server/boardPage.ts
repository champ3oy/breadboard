import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Where the pages that a simulated board serves are shown. They run scripts that people wrote, perhaps not the person
 * looking, so this has an origin of its own that shares nothing with breadboard's, and no network. All it can do is ask
 * the page around it (src/editor/RunExtras.tsx), which passes that on to the board.
 */
function inside() {
  type Answer = { status: number; type: string; body: string };
  const waiting = new Map<number, { done: (a: Answer) => void; fail: (e: Error) => void }>();
  let count = 0, here = 'http://board/', opened = false;
  const hosts = ['board', location.host, '192.168.4.1', '192.168.1.50'];
  const say = (m: object) => parent.postMessage(m, '*');
  const onBoard = (to: unknown) => { const u = new URL(String(to), here); return hosts.includes(u.host) ? u.pathname + u.search : undefined; };
  const ask = (to: unknown, method = 'GET', body?: unknown, type?: string | null) => new Promise<Answer>((done, fail) => {
    const path = onBoard(to);
    if (path === undefined) { fail(new TypeError('A page shown here can only reach the board.')); return; }
    const form = body instanceof FormData ? new URLSearchParams([...body].filter((x): x is [string, string] => typeof x[1] === 'string')) : body;
    waiting.set(++count, { done, fail });
    say({ ask: count, path, method: method.toUpperCase(), body: form === undefined || form === null ? undefined : String(form), type: type ?? (form instanceof URLSearchParams ? 'application/x-www-form-urlencoded' : 'text/plain') });
  });

  window.fetch = async (to, how) => {
    const r = to instanceof Request ? to : undefined, body = how?.body ?? (r && r.method !== 'GET' && r.method !== 'HEAD' ? await r.text() : undefined);
    const a = await ask(r ? r.url : to, how?.method ?? r?.method, body, new Headers(how?.headers ?? r?.headers).get('content-type'));
    return new Response([204, 205, 304].includes(a.status) ? null : a.body, { status: a.status, headers: { 'content-type': a.type } });
  };
  class Asker extends EventTarget {
    readyState = 0; status = 0; statusText = ''; responseText = ''; responseType = ''; response: unknown = ''; responseURL = ''; timeout = 0; withCredentials = false;
    onload: unknown; onerror: unknown; onloadend: unknown; onreadystatechange: unknown;
    private to: unknown; private how = 'GET'; private type: string | null = null; private heard = ''; private off = false;
    open(how: string, to: unknown) { this.how = how; this.to = to; this.off = false; this.now(1); }
    setRequestHeader(k: string, v: string) { if (/^content-type$/i.test(k)) this.type = v; }
    getResponseHeader(k: string) { return /^content-type$/i.test(k) ? this.heard : null; }
    getAllResponseHeaders() { return `content-type: ${this.heard}\r\n`; }
    overrideMimeType() { /* It's all text here. */ }
    abort() { this.off = true; }
    send(body?: unknown) {
      ask(this.to, this.how, body, this.type).then((a) => {
        if (this.off) return;
        this.status = a.status; this.heard = a.type; this.responseText = a.body;
        try { this.response = this.responseType === 'json' ? JSON.parse(a.body) : a.body; } catch { this.response = null; }
        this.now(4); this.tell('load'); this.tell('loadend');
      }, () => { if (this.off) return; this.now(4); this.tell('error'); this.tell('loadend'); });
    }
    private now(state: number) { this.readyState = state; this.tell('readystatechange'); }
    private tell(what: string) { const e = new Event(what), f = (this as unknown as Record<string, unknown>)[`on${what}`]; if (typeof f === 'function') f.call(this, e); this.dispatchEvent(e); }
  }
  Object.assign(window, { XMLHttpRequest: Asker });
  // Without an origin there's nowhere to keep things, so they last as long as the page does.
  for (const name of ['localStorage', 'sessionStorage']) {
    const kept = new Map<string, string>();
    Object.defineProperty(window, name, { value: { getItem: (k: string) => kept.get(String(k)) ?? null, setItem: (k: string, v: string) => { kept.set(String(k), String(v)); }, removeItem: (k: string) => { kept.delete(String(k)); }, clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } } });
  }

  const send = (form: HTMLFormElement, by?: HTMLElement | null) => {
    const fields = new URLSearchParams(), press = by as HTMLButtonElement | null | undefined;
    new FormData(form).forEach((v, k) => { if (typeof v === 'string') fields.append(k, v); });
    if (press?.name) fields.append(press.name, press.value);
    const path = onBoard(press?.getAttribute('formaction') ?? form.getAttribute('action') ?? here);
    if (path === undefined) return;
    if (form.method === 'post') say({ go: path, form: fields.toString() }); else say({ go: `${path.split('?')[0]}?${fields.toString()}` });
  };
  HTMLFormElement.prototype.submit = function () { send(this); };
  const follow = () => {
    addEventListener('message', hear);
    addEventListener('click', (e) => {
      const link = (e.target as Element).closest?.('a[href]'), href = link?.getAttribute('href');
      if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return;
      const stopped = e.defaultPrevented, path = onBoard(href);
      e.preventDefault();
      if (!stopped && path !== undefined) say({ go: path });
    });
    addEventListener('submit', (e) => { if (e.defaultPrevented) return; e.preventDefault(); send(e.target as HTMLFormElement, e.submitter); });
  };
  function hear(e: MessageEvent) {
    if (e.source !== parent) return;
    const m = e.data as { open?: string; path?: string; answer?: number; status?: number; type?: string; body?: string };
    if (m.open !== undefined && !opened) {
      opened = true; here = new URL(m.path ?? '/', here).href;
      document.open(); // This forgets who was listening, so that comes after.
      follow();
      document.write(m.open);
      document.close();
    }
    const w = m.answer === undefined ? undefined : waiting.get(m.answer);
    if (!w) return;
    waiting.delete(m.answer!);
    if (m.status) w.done({ status: m.status, type: m.type ?? 'text/plain', body: m.body ?? '' }); else w.fail(new TypeError('The board didn’t answer.'));
  }
  addEventListener('message', hear);
  say({ ready: true });
}

export const BOARD_PAGE = '/board-page';
const HEADERS = {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-frame-options': 'SAMEORIGIN', 'cross-origin-resource-policy': 'cross-origin', 'cross-origin-embedder-policy': 'require-corp', 'referrer-policy': 'no-referrer',
  'content-security-policy': "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
};
export function boardPage(req: IncomingMessage, res: ServerResponse, next: () => void) {
  if (req.url?.split('?')[0] !== BOARD_PAGE) return next();
  res.writeHead(200, HEADERS);
  res.end(req.method === 'HEAD' ? undefined : `<!doctype html><meta charset="utf-8"><title>The board’s page</title><script>(${inside.toString()})()</script>`);
}
