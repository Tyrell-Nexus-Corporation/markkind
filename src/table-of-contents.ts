// Presentation-only navigation. Labels are text and targets are existing sanitized headings.
export function tableOfContents(details: HTMLDetailsElement, surface: HTMLElement): { update(): void; clear(): void } {
  const summary = document.createElement('summary');
  summary.textContent = 'Table of contents';
  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'Table of contents');
  details.append(summary, nav);
  details.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !details.open) return;
    event.preventDefault();
    details.open = false;
    summary.focus({ preventScroll: true });
  });
  return {
    update() {
      const focused = document.hasFocus() && nav.contains(document.activeElement) ? document.activeElement : null;
      const previous = focused?.getAttribute('href');
      const offset = nav.scrollTop;
      const list = document.createElement('ol');
      const parents: { level: number; item: HTMLLIElement }[] = [];
      let replacement: HTMLAnchorElement | undefined;
      for (const heading of surface.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')) {
        const level = Number(heading.tagName[1]);
        while (parents.length && (parents.at(-1)?.level ?? 0) >= level) parents.pop();
        const parent = parents.at(-1);
        let container = list;
        if (parent) {
          let nested = parent.item.querySelector<HTMLOListElement>(':scope > ol');
          if (!nested) { nested = document.createElement('ol'); parent.item.append(nested); }
          container = nested;
        }
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.textContent = heading.textContent?.trim() || 'Untitled heading';
        link.dir = 'auto';
        // Set a local fragment only. Never copy document markup, URLs or attributes.
        link.setAttribute('href', '#' + encodeURIComponent(heading.id));
        link.addEventListener('click', event => {
          event.preventDefault();
          if (!surface.contains(heading)) return;
          details.open = false;
          heading.tabIndex = -1;
          heading.scrollIntoView();
          heading.focus({ preventScroll: true });
        });
        if (link.getAttribute('href') === previous) replacement = link;
        item.append(link); container.append(item);
        parents.push({ level, item });
      }
      if (list.childElementCount) nav.replaceChildren(list);
      else {
        const empty = document.createElement('p');
        empty.textContent = 'No headings in this document.';
        nav.replaceChildren(empty);
      }
      details.hidden = false;
      nav.scrollTop = offset;
      if (focused) (replacement ?? summary).focus({ preventScroll: true });
    },
    clear() {
      details.open = false;
      details.hidden = true;
      nav.replaceChildren();
    }
  };
}
