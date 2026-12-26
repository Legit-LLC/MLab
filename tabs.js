// Groups the side panel into tabs
(() => {
  const aside = document.querySelector('aside');
  const WHERE = { Map: ['Map', 'Trip Packs', 'My markers', 'Find', 'Tools', 'Places', 'Offline elevation', 'My position'],
    Data: ['Gold data', 'Gold score', 'Gold scores', 'Downloads (this view)', 'More downloads', 'Human activity', 'Rules and sync', 'Sources'],
    Finds: ['Field log', 'Finds', 'Phone', 'Tone reader', 'Gold odds'], Photos: ['Then and now', 'Photo tools'], Settings: ['App', 'Help'] };
  for (const box of [...aside.children]) if (box.tagName === 'DIV' && box.firstElementChild?.tagName === 'H3') box.replaceWith(...box.children);
  const title = aside.querySelector('h1'), status = document.getElementById('status'), bar = Object.assign(document.createElement('div'), { id: 'tabs' });
  const panels = Object.fromEntries(Object.keys(WHERE).map(n => [n, document.createElement('div')]));
  let current = 'Map';
  for (const node of [...aside.children]) {
    if (node === title || node === status) continue;
    if (node.tagName === 'H3') current = Object.keys(WHERE).find(k => WHERE[k].includes(node.textContent)) || 'Settings';
    const restore = /^(Restore backup|Back up)$/.test(node.textContent);
    panels[node.tagName === 'DETAILS' || restore ? 'Settings' : current].append(node);
  }
  function show(name) {
    for (const [n, p] of Object.entries(panels)) p.hidden = n !== name;
    for (const b of bar.children) b.className = b.textContent === name ? 'on' : '';
  }
  bar.append(...Object.keys(panels).map(n => Object.assign(document.createElement('button'), { textContent: n, onclick: () => show(n) })));
  aside.append(title, bar, status, ...Object.values(panels));
  show('Map');
})();
