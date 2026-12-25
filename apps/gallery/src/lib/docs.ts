import { getCollection } from 'astro:content';
import { REPO, url } from './data.ts';

export const pages = (await getCollection('docs')).sort((a, b) => Number(a.data.order) - Number(b.data.order));

/** Documentation links work on GitHub as written; here they are pointed at the site or the repository. */
export function siteLinks(html: string): string {
  let tables = 0;
  return html
    .replace(/href="([\w-]+)\.md(#[\w-]+)?"/g, (_, page, hash = '') => `href="${url(`docs/${page}/`)}${hash}"`)
    .replace(/<a href="\.\.\/([^"]+)">(.*?)<\/a>/g, (_, p: string, label: string) => {
      if (/^(schemas|catalog)\/.*\.json$/.test(p)) return `<a href="${url(p)}">${label}</a>`;
      if (p === 'examples/recipes') return `<a href="${url('scenes/')}">${label}</a>`;
      if (p === 'catalog/devices') return `<a href="${url('devices/')}">${label}</a>`;
      return REPO ? `<a href="${REPO}/blob/main/${p}">${label}</a>` : label;
    })
    .replace(/<pre/g, '<pre tabindex="0"')
    .replace(/<table>/g, () => `<div class="scroll" tabindex="0" role="region" aria-label="Table ${++tables}"><table>`)
    .replace(/<\/table>/g, '</table></div>');
}
