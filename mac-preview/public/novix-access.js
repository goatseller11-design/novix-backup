'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const pages = new Map([['privacy','Privacy Policy'], ['terms','Terms of Service'], ['support','Novix Support']]);
  const dialog = byId('nv-info');
  const region = dialog.querySelector('.nv-body');
  const accept = byId('nv-accept');
  const close = byId('nv-close');

  // Static, operator-approved links only. Never evaluate supplied creative or fetch an ad on page load.
  const links = {
    discord: '',
    sponsor: null // {name: '…', url: 'https://…', text: '…'}
  };
  function externalLink(value) {
    let url;
    try { url = new URL(value); } catch { return null; }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const link = document.createElement('a');
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer external';
    return link;
  }
  const invite = externalLink(links.discord);
  if (invite && /^https:\/\/(?:discord\.gg\/|discord\.com\/invite\/)[A-Za-z0-9_-]+\/?$/.test(invite.href)) {
    const pending = byId('nv-discord');
    invite.className = pending.className;
    invite.append(...pending.childNodes);
    invite.querySelector('small').textContent = 'Join the Novix server';
    pending.replaceWith(invite);
  }
  const sponsor = links.sponsor;
  const slot = byId('nv-sponsor');
  if (slot && sponsor?.name?.trim() && sponsor.text?.trim()) {
    const link = externalLink(sponsor.url);
    if (link) {
      link.rel += ' sponsored';
      link.textContent = sponsor.name + ' · ' + sponsor.text;
      slot.append(link);
      slot.hidden = false;
    }
  }

  function showInfo(section) {
    if (!pages.has(section)) return;
    byId('nv-title').textContent = pages.get(section);
    for (const page of dialog.querySelectorAll('[data-page]')) page.hidden = page.dataset.page !== section;
    for (const tab of dialog.querySelectorAll('nav a')) {
      if (tab.dataset.info === section) tab.setAttribute('aria-current','page');
      else tab.removeAttribute('aria-current');
    }
    if (!dialog.open) dialog.showModal();
    region.scrollTop = 0;
    // Keep the heading and first paragraph visible, including on small screens.
    region.focus({preventScroll:true,focusVisible:false});
  }
  document.addEventListener('click', event => {
    const link = event.target.closest('a[data-info]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    showInfo(link.dataset.info);
  });
  close.onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    const url = new URL(location.href);
    if (url.searchParams.has('info')) {
      url.searchParams.delete('info');
      history.replaceState(history.state,'',url);
    }
  });
  window.novixSitePanel = name => showInfo(name === 'Contact' ? 'support' : name.toLowerCase());
  const requested = new URL(location.href).searchParams.get('info');
  if (requested) showInfo(requested);
  if (!accept) return;
  const decline = byId('nv-decline');
  const error = byId('nv-failure');
  const toggle = paused => {
    byId('nv-intro').hidden = paused;
    byId('nv-paused').hidden = !paused;
    byId(paused ? 'nv-paused-title' : 'nv-welcome-title').focus();
  };
  decline.onclick = () => toggle(true);
  byId('nv-return').onclick = () => toggle(false);
  accept.onclick = async () => {
    accept.disabled = decline.disabled = true;
    error.hidden = true;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 10000);
    const options = {cache:'no-store', signal:timeout.signal, credentials:'same-origin'};
    try {
      const save = await fetch('/agreement', {...options, method:'POST', headers:{'X-Novix-Agreement':accept.dataset.version}});
      if (save.status !== 204) throw Error();
      const check = await fetch('/agreement',options);
      if (check.status !== 204) {
        error.textContent = 'Allow first-party cookies for Novix, then try again.';
        error.hidden = false;
        return;
      }
      location.reload();
    } catch {
      error.textContent = 'Couldn’t save your choice. Check your connection or reload and try again.';
      error.hidden = false;
    } finally {
      clearTimeout(timer);
      accept.disabled = decline.disabled = false;
    }
  };
})();
