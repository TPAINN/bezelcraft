/** Filters the static list in place and mirrors the state in the address, so Back and shared links work. */
const gallery = document.querySelector<HTMLElement>('[data-gallery]')!;
const form = gallery.querySelector('form')!;
const items = [...gallery.querySelectorAll<HTMLElement>('.grid > li')];
const count = gallery.querySelector<HTMLElement>('[data-count]')!;
const empty = gallery.querySelector<HTMLElement>('[data-empty]')!;
const fields = [...form.elements].filter((e): e is HTMLInputElement | HTMLSelectElement => e instanceof HTMLInputElement || e instanceof HTMLSelectElement);

function read() {
  const query = new URLSearchParams(location.search);
  for (const f of fields) {
    const v = query.get(f.name) ?? '';
    f.value = f instanceof HTMLSelectElement && ![...f.options].some((o) => o.value === v) ? '' : v;
  }
}
function apply() {
  const v = Object.fromEntries(fields.map((f) => [f.name, f.value.trim()]));
  const words = (v.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const li of items) {
    const d = li.dataset;
    const ok =
      words.every((w) => d.text!.includes(w)) &&
      (!v.category || d.category === v.category) &&
      (!v.shape || d.shape!.split(' ').includes(v.shape)) &&
      (!v.format || d.format!.split(' ').includes(v.format)) &&
      (!v.screens || d.screens === v.screens) &&
      (!v.max || (d.size !== '' && Number(d.size) <= Number(v.max) * 1024)) &&
      (!v.license || d.license === v.license) &&
      (!v.fidelity || d.fidelity === v.fidelity);
    li.hidden = !ok;
    if (ok) shown++;
  }
  count.textContent = shown === items.length ? `${shown} devices` : `${shown} of ${items.length} devices`;
  empty.hidden = shown > 0;
}
function write() {
  const query = new URLSearchParams(fields.filter((f) => f.value.trim()).map((f) => [f.name, f.value.trim()]));
  history.replaceState(null, '', query.size ? `?${query}` : location.pathname);
  apply();
}
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('input', write);
form.addEventListener('reset', () => queueMicrotask(write));
gallery.querySelector('[data-clear]')!.addEventListener('click', () => {
  form.reset();
  form.querySelector('input')!.focus();
});
addEventListener('popstate', () => (read(), apply()));
read();
apply();
