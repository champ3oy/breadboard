import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DOCS_PAGES } from '../src/routes/docs/pages';
import { headOf, robots, sitemap, withHead } from './head';

const html = readFileSync('index.html', 'utf8'), at = (path: string) => withHead(html, path, 'https://bread.test');

describe('what search engines and chat apps see', () => {
  it('gives every public page its own words and a picture that exists', () => {
    const pages = ['/', ...DOCS_PAGES.map((p) => p.path)].map(headOf);
    expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
    for (const p of [...pages, headOf('/join/x')]) expect(existsSync(`public/og/${p.image}.png`), p.image).toBe(true);
    for (const p of pages) expect(sitemap('https://bread.test')).toContain(`<loc>https://bread.test${p.listed}</loc>`);
    expect(at('/docs/mcp/')).toContain('<meta property="og:image" content="https://bread.test/og/mcp.png" />');
    expect(at('/docs').match(/<title>|name="description"/g)).toHaveLength(2);
    expect(at('/signin')).toContain('<link rel="canonical" href="https://bread.test/" />');
    expect(robots('https://bread.test')).toContain('Sitemap: https://bread.test/sitemap.xml');
  });
  it('keeps private pages out of search, and gives nothing away', () => {
    for (const path of ['/p/abc', '/join/secret', '/agents', '/reset/secret', '/authorize', '/docs/nope', '/"><script>']) {
      const page = at(path);
      expect(page).toContain('<meta name="robots" content="noindex" />');
      expect(page).not.toMatch(/canonical|secret|abc|"><script>/);
    }
  });
});
