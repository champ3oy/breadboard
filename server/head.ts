import { DOCS_PAGES } from '../src/routes/docs/pages.ts';

/** What search engines and chat apps are told about a page. They read the HTML as it's sent, and may never run the app. */
type Head = { title: string; text: string; image: string; alt: string; /** The address to list it under. Without one, it stays out of search results. */ listed?: string };
const LINE = 'Build the whole device before you buy a single part';
const HOME: Head = {
  title: 'breadboard: build electronics in your browser first', image: 'home', alt: `breadboard. ${LINE}.`, listed: '/',
  text: 'Wire up real parts, write the code and watch it run, then design the PCB and a 3D-printed case. All in your browser, before you buy anything.',
};
const DOCS = new Map<string, Head>(DOCS_PAGES.map((p) => [p.path, { title: `${p.name} · breadboard docs`, text: p.intro, image: p.slug || 'get-started', alt: `breadboard docs: ${p.name}`, listed: p.path }]));

export function headOf(path: string): Head {
  const at = path.replace(/(.)\/+$/, '$1');
  if (at === '/' || at === '/welcome' || at === '/signin' || at === '/signup') return HOME;
  // It says nothing of whose project it is, or its name: links get pasted where others can see.
  if (at.startsWith('/join/')) return { title: 'You’re invited to a project on breadboard', text: 'Open it to look around, or build it together.', image: 'invite', alt: 'breadboard. You’re invited to a project.' };
  return DOCS.get(at) ?? { ...HOME, title: 'breadboard', listed: undefined };
}

const safe = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** The app's page, with the title, description and picture for one address in it. */
export function withHead(html: string, path: string, origin: string): string {
  const { title, text, image, alt, listed } = headOf(path), picture = `${origin}/og/${image}.png`;
  const tag = (kind: 'name' | 'property', key: string, value: string) => `<meta ${kind}="${key}" content="${safe(value)}" />`;
  const tags = [
    `<title>${safe(title)}</title>`, tag('name', 'description', text),
    ...(listed ? [`<link rel="canonical" href="${safe(origin + listed)}" />`, tag('property', 'og:url', origin + listed)] : [tag('name', 'robots', 'noindex')]),
    tag('property', 'og:type', 'website'), tag('property', 'og:site_name', 'breadboard'), tag('property', 'og:title', title), tag('property', 'og:description', text),
    tag('property', 'og:image', picture), tag('property', 'og:image:width', '1200'), tag('property', 'og:image:height', '630'), tag('property', 'og:image:alt', alt),
    tag('name', 'twitter:card', 'summary_large_image'),
  ].join('\n    ');
  return html.replace(/<meta name="description"[^>]*>\s*/, '').replace(/<title>[^<]*<\/title>/, () => tags);
}

/** Nothing is blocked: the docs need the API to show, and private pages say so themselves, which only works if they can be read. */
export const robots = (origin: string) => `User-agent: *\nDisallow:\n\nSitemap: ${origin}/sitemap.xml\n`;
export const sitemap = (origin: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', ...DOCS.keys()].map((p) => `  <url><loc>${safe(origin + p)}</loc></url>`).join('\n')}\n</urlset>\n`;
