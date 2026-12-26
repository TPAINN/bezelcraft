/** Filters the static list in place and mirrors the state in the address, so Back and shared links work. */
const gallery = document.querySelector<HTMLElement>('[data-gallery]')!;
const form = gallery.querySelector('form')!;
const items = [...gallery.querySelectorAll<HTMLElement>('.grid > li')];
const count = gallery.querySelector<HTMLElement>('[data-count]')!;
const empty = gallery.querySelector<HTMLElement>('[data-empty]')!;
type Field = HTMLInputElement | HTMLSelectElement | RadioNodeList;
const names = [...new Set([...form.elements].map((e) => (e as HTMLInputElement).name).filter(Boolean))];

function read() {
  const query = new URLSearchParams(location.search);
  for (const name of names) {
    const field = form.elements.namedItem(name) as Field;
    field.value = '';
    field.value = query.get(name) ?? '';
    // An address with a value that no longer exists falls back to "any".
    if (field instanceof HTMLSelectElement && field.selectedIndex < 0) field.value = '';
    if (field instanceof RadioNodeList && field.value === '') field.value = '';
  }
}
function apply() {
  const v = Object.fromEntries([...new FormData(form)].map(([k, x]) => [k, String(x).trim()]));
  const words = (v.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const li of items) {
    const d = li.dataset;
    const ok =
      words.every((w) => d.text!.includes(w)) &&
      (['category', 'poses', 'license', 'fidelity'] as const).every((k) => !v[k] || d[k] === v[k]) &&
      (['shape', 'format'] as const).every((k) => !v[k] || d[k]!.split(' ').includes(v[k])) &&
      (!v.max || (d.size !== '' && Number(d.size) <= Number(v.max) * 1024));
    li.hidden = !ok;
    if (ok) shown++;
  }
  count.textContent = shown === items.length ? `${shown} devices` : `${shown} of ${items.length} devices`;
  empty.hidden = shown > 0;
}
function write() {
  const query = new URLSearchParams([...new FormData(form)].map(([k, x]) => [k, String(x).trim()]).filter(([, x]) => x) as [string, string][]);
  history.replaceState(null, '', query.size ? `?${query}` : location.pathname);
  apply();
}
form.addEventListener('submit', (e) => e.preventDefault());
// The category buttons sit outside the form element and belong to it by their form attribute.
gallery.addEventListener('input', write);
form.addEventListener('reset', () => queueMicrotask(write));
gallery.querySelector('[data-clear]')!.addEventListener('click', () => {
  form.reset();
  form.querySelector('input')!.focus();
});
addEventListener('popstate', () => (read(), apply()));
read();
apply();
