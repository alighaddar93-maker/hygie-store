/* ============================================================
   Hygie Store — logique de l'application
   ============================================================ */

const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  settings: { ...DB.DEFAULT_SETTINGS },
  products: [],
  movements: [],
  sales: [],
  categories: [],
  cart: [],           // [{productId, name, price, qty, stock}]
  view: 'dashboard'
};

/* ---------------- utilitaires ---------------- */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function money(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('fr-FR') + ' ' + state.settings.currency;
}
function num(n) { return (Number(n) || 0).toLocaleString('fr-FR'); }

/* Devises possibles pour le prix d'achat chez le fournisseur (import). */
const CURRENCIES = [
  { code: 'EUR', symbol: '€',   label: 'Euro (€)' },
  { code: 'USD', symbol: '$',   label: 'Dollar US ($)' },
  { code: 'AED', symbol: 'AED', label: 'Dirham EAU (AED)' },
  { code: 'XAF', symbol: 'FCFA', label: 'Franc CFA (FCFA)' }
];

function supplierMoney(p) {
  if (!p.supplierPrice) return '';
  const c = CURRENCIES.find(x => x.code === (p.supplierCurrency || 'EUR')) || CURRENCIES[0];
  const v = Number(p.supplierPrice);
  const txt = (Number.isInteger(v) ? v : v.toFixed(2)).toString().replace('.', ',');
  return c.code === 'USD' ? txt + ' ' + c.symbol : txt + ' ' + c.symbol;
}

function dateLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return "Aujourd'hui " + time;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) + ' ' + time;
}
function isToday(iso) {
  return new Date(iso).toDateString() === new Date().toDateString();
}

/* Champs <input type="datetime-local"> : ils travaillent en heure locale
   sans fuseau, alors que la base stocke de l'ISO UTC. */
function localNow(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fromLocalInput(value) {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d) ? null : d.toISOString();
}

const monthKey = (iso) => {
  const d = new Date(iso);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
};
function monthLabel(key) {
  const [y, m] = key.split('-');
  const s = new Date(Number(y), Number(m) - 1, 1)
    .toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const MOVE_LABEL = { in: 'Entrée', out: 'Sortie', sale: 'Vente', adjust: 'Correction' };

function stockBadge(p) {
  if (p.qty <= 0) return `<span class="badge badge--danger">Rupture</span>`;
  if (p.qty <= p.minQty) return `<span class="badge badge--warn">${num(p.qty)} ${esc(p.unit || '')}</span>`;
  return `<span class="badge badge--ok">${num(p.qty)} ${esc(p.unit || '')}</span>`;
}

/* Réduit et compresse la photo avant de l'enregistrer : une photo de tablette
   fait 3-5 Mo, on la ramène à ~50 Ko pour ne pas saturer la mémoire locale. */
const PHOTO_MAX = 700;
const PHOTO_QUALITY = 0.72;

async function compressPhoto(file) {
  const draw = (img, w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', PHOTO_QUALITY);
  };
  const size = (sw, sh) => {
    const s = Math.min(1, PHOTO_MAX / Math.max(sw, sh));
    return [Math.round(sw * s), Math.round(sh * s)];
  };

  // createImageBitmap redresse aussi les photos prises de travers (EXIF)
  if (window.createImageBitmap) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const [w, h] = size(bmp.width, bmp.height);
      const out = draw(bmp, w, h);
      bmp.close();
      return out;
    } catch (_) { /* on bascule sur la méthode de secours */ }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const [w, h] = size(img.naturalWidth, img.naturalHeight);
      resolve(draw(img, w, h));
      URL.revokeObjectURL(url);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible')); };
    img.src = url;
  });
}

const NO_PHOTO_SVG = `<svg viewBox="0 0 24 24"><path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm0 2v10h16V7H4Zm3 8 3-4 2 2.5L15 10l3 5H7Zm1.5-5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z"/></svg>`;

/* Ligne affichée sous le nom : contenance puis référence. */
function subLine(p) {
  const bits = [];
  if (p.size) bits.push(`<b class="size">${esc(p.size)}</b>`);
  if (p.sku) bits.push('Réf. ' + esc(p.sku));
  return bits.join(' · ');
}

function thumb(p) {
  return p.photo
    ? `<img class="thumb" src="${p.photo}" alt="${esc(p.name)}" data-photo="${p.id}" loading="lazy">`
    : `<span class="thumb thumb--none">${NO_PHOTO_SVG}</span>`;
}

function emptyState(title, text) {
  return `<div class="empty">
    <svg viewBox="0 0 24 24"><path d="m12 2 9 4.5v11L12 22l-9-4.5v-11L12 2Zm0 2.2L5.6 7.4 12 10.6l6.4-3.2L12 4.2ZM5 9.1v7.2l6 3v-7.2l-6-3Zm14 0-6 3v7.2l6-3V9.1Z"/></svg>
    <strong>${esc(title)}</strong><p>${esc(text)}</p></div>`;
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' toast--' + kind : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .25s, transform .25s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    setTimeout(() => el.remove(), 250);
  }, 2600);
}

/* ---------------- modale ---------------- */

let modalOnSubmit = null;

function openModal({ title, body, submitLabel = 'Enregistrer', submitClass = 'btn--primary', onSubmit }) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = body;
  $('#modalFoot').innerHTML = `
    <button class="btn" data-close>Annuler</button>
    ${onSubmit ? `<button class="btn ${submitClass}" id="modalSubmit">${esc(submitLabel)}</button>` : ''}`;
  modalOnSubmit = onSubmit || null;
  $('#modal').hidden = false;
  if (onSubmit) $('#modalSubmit').onclick = () => modalOnSubmit && modalOnSubmit();
  const first = $('#modalBody input, #modalBody select, #modalBody textarea');
  if (first) setTimeout(() => first.focus(), 60);
}
function closeModal() { $('#modal').hidden = true; modalOnSubmit = null; }

function confirmDialog(title, text, submitLabel, onYes) {
  openModal({
    title,
    body: `<p class="hint" style="margin:0">${esc(text)}</p>`,
    submitLabel,
    submitClass: 'btn--danger',
    onSubmit: () => { closeModal(); onYes(); }
  });
}

/* ---------------- chargement / rendu ---------------- */

async function refresh() {
  const [settings, products, movements, sales, categories] = await Promise.all([
    DB.getSettings(), DB.all('products'), DB.all('movements'), DB.all('sales'), DB.all('categories')
  ]);
  state.settings = settings;
  state.products = products.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  state.movements = movements.sort((a, b) => b.date.localeCompare(a.date));
  state.sales = sales.sort((a, b) => b.date.localeCompare(a.date));
  state.categories = categories.sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  $('#brandName').textContent = settings.shopName;
  document.title = settings.shopName + ' — Gestion de stock';

  renderDashboard();
  renderCategoryTiles();
  renderCatManager();
  renderProducts();
  renderMovements();
  renderPos();
  renderCart();
  renderReports();
  fillSettingsForm();
}

/* ---------- catégories ---------- */

// nombre d'articles et valeur du stock pour une catégorie donnée
function catStats(name) {
  const items = state.products.filter(p => (p.category || '') === name);
  return {
    count: items.length,
    stock: items.reduce((s, p) => s + p.qty, 0),
    low: items.filter(p => p.qty <= p.minQty).length
  };
}

function renderCategoryTiles() {
  const tiles = state.categories.map(c => {
    const s = catStats(c.name);
    return `<button class="cat" data-cat="${esc(c.name)}">
      <span class="cat__ini">${esc(c.name.trim().charAt(0) || '?')}</span>
      <span class="cat__txt">
        <span class="cat__name">${esc(c.name)}</span>
        <span class="cat__sub">${s.count} article${s.count > 1 ? 's' : ''} · ${num(s.stock)} en stock${s.low ? ' · ⚠ ' + s.low : ''}</span>
      </span></button>`;
  });

  const orphans = catStats('');
  if (orphans.count) {
    tiles.push(`<button class="cat cat--none" data-cat="__none__">
      <span class="cat__ini">?</span>
      <span class="cat__txt">
        <span class="cat__name">Sans catégorie</span>
        <span class="cat__sub">${orphans.count} article${orphans.count > 1 ? 's' : ''} à classer</span>
      </span></button>`);
  }

  tiles.push(`<button class="cat cat--add" id="tileAddCat">+ Nouvelle catégorie</button>`);
  $('#catTiles').innerHTML = tiles.join('');
}

function renderCatManager() {
  $('#catManager').innerHTML = state.categories.length
    ? state.categories.map(c => {
        const s = catStats(c.name);
        return `<div class="cat-row">
          <div class="cat-row__main">
            <div class="cat-row__name">${esc(c.name)}</div>
            <div class="cat-row__sub">${s.count} article${s.count > 1 ? 's' : ''}</div>
          </div>
          <button class="icon-btn" title="Renommer" data-cat-edit="${c.id}">
            <svg viewBox="0 0 24 24"><path d="M3 17.2V21h3.8L17.8 10 14 6.2 3 17.2ZM20.7 7.1a1 1 0 0 0 0-1.4l-2.4-2.4a1 1 0 0 0-1.4 0L15 5.2 18.8 9l1.9-1.9Z"/></svg></button>
          <button class="icon-btn icon-btn--danger" title="Supprimer" data-cat-del="${c.id}">
            <svg viewBox="0 0 24 24"><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12ZM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4Z"/></svg></button>
        </div>`;
      }).join('')
    : `<p class="hint" style="margin:0">Aucune catégorie pour le moment.</p>`;
}

function openCategoryModal(cat) {
  const editing = !!cat;
  openModal({
    title: editing ? 'Renommer la catégorie' : 'Nouvelle catégorie',
    body: `<label class="lbl">Nom de la catégorie *
        <input class="input" id="cName" type="text" value="${esc(cat ? cat.name : '')}" placeholder="Ex : Parfums">
      </label>`,
    submitLabel: editing ? 'Renommer' : 'Créer',
    onSubmit: async () => {
      const name = $('#cName').value.trim();
      if (!name) { toast('Le nom est obligatoire', 'err'); return; }
      const clash = state.categories.some(c =>
        c.name.toLowerCase() === name.toLowerCase() && (!editing || c.id !== cat.id));
      if (clash) { toast('Cette catégorie existe déjà', 'err'); return; }

      if (editing) { await DB.renameCategory(cat.id, name); toast('Catégorie renommée', 'ok'); }
      else { await DB.add('categories', { name, createdAt: new Date().toISOString() }); toast('Catégorie créée', 'ok'); }
      closeModal();
      await refresh();
    }
  });
}

// clic sur une tuile → écran Articles filtré sur cette catégorie
function showCategory(name) {
  $('#categoryFilter').value = name === '__none__' ? '__none__' : name;
  $('#productSearch').value = '';
  $('#supplierFilter').value = '';
  $('#stockFilter').value = '';
  goto('products');
  renderProducts();
}

/* ---------- tableau de bord ---------- */
function renderDashboard() {
  $('#todayLabel').textContent = new Date().toLocaleDateString('fr-FR',
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const stockValue = state.products.reduce((s, p) => s + p.qty * (p.purchasePrice || 0), 0);
  const low = state.products.filter(p => p.qty <= p.minQty);
  const todaySales = state.sales.filter(s => isToday(s.date));
  const revenue = todaySales.reduce((s, v) => s + v.total, 0);

  $('#kpis').innerHTML = [
    kpi('', `<path d="m12 2 9 4.5v11L12 22l-9-4.5v-11L12 2Zm0 2.2L5.6 7.4 12 10.6l6.4-3.2L12 4.2ZM5 9.1v7.2l6 3v-7.2l-6-3Zm14 0-6 3v7.2l6-3V9.1Z"/>`,
        num(state.products.length), 'Produits référencés'),
    kpi('', `<path d="M12 1v2.1c3.9.5 7 3.8 7 7.9a8 8 0 0 1-16 0h2a6 6 0 1 0 6-6v2.5L7.5 4 11 .5V1h1Zm.5 6h-1v4.2l3.4 2 .5-.9-2.9-1.7V7Z"/>`,
        money(stockValue), 'Valeur du stock'),
    kpi(low.length ? 'warn' : 'ok', `<path d="M12 2 1 21h22L12 2Zm0 4 7.5 13h-15L12 6Zm-1 4v5h2v-5h-2Zm0 6v2h2v-2h-2Z"/>`,
        num(low.length), 'Produits à réapprovisionner'),
    kpi('ok', `<path d="M7 4h14l-1.5 9h-11L7 4Zm-1.6-2H2v2h2.2l2.6 12.3A2 2 0 0 0 8.8 18H20v-2H9.1l-.3-1.5h11.4L22 2H5.9Z"/>`,
        money(revenue), `Recettes du jour · ${todaySales.length} vente${todaySales.length > 1 ? 's' : ''}`)
  ].join('');

  $('#lowStockList').innerHTML = low.length
    ? low.sort((a, b) => a.qty - b.qty).slice(0, 8).map(p => `
        <div class="list__row">
          ${thumb(p)}
          <div class="list__main">
            <div class="list__name">${esc(p.name)}${p.size ? ` <span class="size">${esc(p.size)}</span>` : ''}</div>
            <div class="list__sub">Seuil d'alerte : ${num(p.minQty)} ${esc(p.unit || '')}</div>
          </div>
          ${stockBadge(p)}
          <button class="btn" data-restock="${p.id}" style="min-height:38px;padding:0 12px">Réapprovisionner</button>
        </div>`).join('')
    : emptyState('Tout va bien', 'Aucun produit sous son seuil d\'alerte.');

  $('#recentMoves').innerHTML = state.movements.length
    ? state.movements.slice(0, 8).map(m => `
        <div class="list__row">
          <div class="list__main">
            <div class="list__name">${esc(m.productName)}</div>
            <div class="list__sub">${esc(dateLabel(m.date))}${m.note ? ' · ' + esc(m.note) : ''}</div>
          </div>
          <span class="badge badge--${m.type}">${m.delta > 0 ? '+' : ''}${num(m.delta)}</span>
        </div>`).join('')
    : emptyState('Aucun mouvement', 'Les entrées, sorties et ventes apparaîtront ici.');
}

function kpi(kind, path, value, label) {
  return `<div class="kpi ${kind ? 'kpi--' + kind : ''}">
    <div class="kpi__ico"><svg viewBox="0 0 24 24">${path}</svg></div>
    <div class="kpi__txt">
      <div class="kpi__val" title="${esc(value)}">${esc(value)}</div>
      <div class="kpi__lbl">${esc(label)}</div>
    </div></div>`;
}

/* ---------- produits ---------- */
function renderProducts() {
  const q = $('#productSearch').value.trim().toLowerCase();
  const cat = $('#categoryFilter').value;
  const sup = $('#supplierFilter').value;
  const stock = $('#stockFilter').value;

  // options de catégorie : celles créées + celles restées sur des articles
  const catNames = [...new Set([
    ...state.categories.map(c => c.name),
    ...state.products.map(p => p.category).filter(Boolean)
  ])].sort((a, b) => a.localeCompare(b, 'fr'));
  $('#categoryFilter').innerHTML = '<option value="">Toutes les catégories</option>' +
    catNames.map(c => `<option value="${esc(c)}"${c === cat ? ' selected' : ''}>${esc(c)}</option>`).join('') +
    `<option value="__none__"${cat === '__none__' ? ' selected' : ''}>Sans catégorie</option>`;

  // options de fournisseur
  const sups = [...new Set(state.products.map(p => p.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  $('#supplierFilter').innerHTML = '<option value="">Tous les fournisseurs</option>' +
    sups.map(s => `<option value="${esc(s)}"${s === sup ? ' selected' : ''}>${esc(s)}</option>`).join('');

  const rows = state.products.filter(p => {
    if (cat === '__none__' && p.category) return false;
    if (cat && cat !== '__none__' && p.category !== cat) return false;
    if (sup && p.supplier !== sup) return false;
    if (stock === 'low' && !(p.qty <= p.minQty && p.qty > 0)) return false;
    if (stock === 'out' && p.qty > 0) return false;
    if (q && !(p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q)
               || (p.supplier || '').toLowerCase().includes(q)
               || (p.size || '').toLowerCase().includes(q))) return false;
    return true;
  });

  const filtre = cat === '__none__' ? ' · sans catégorie' : cat ? ' · ' + cat : '';
  $('#productsCount').textContent = state.products.length
    ? `${rows.length} article${rows.length > 1 ? 's' : ''} sur ${state.products.length}${filtre}`
    : 'Aucun article pour le moment';

  $('#productsBody').innerHTML = rows.length ? rows.map(p => `
    <tr>
      <td>
        <div class="t-cell">
          ${thumb(p)}
          <div>
            <div class="t-name">${esc(p.name)}</div>
            ${subLine(p) ? `<div class="t-sub">${subLine(p)}</div>` : ''}
          </div>
        </div>
      </td>
      <td>${p.category ? `<span class="tag">${esc(p.category)}</span>` : '<span class="t-sub">—</span>'}</td>
      <td>
        ${p.supplier ? esc(p.supplier) : '<span class="t-sub">—</span>'}
        ${supplierMoney(p) ? `<div class="t-sub"><b class="devise">${esc(supplierMoney(p))}</b></div>` : ''}
      </td>
      <td class="num">${money(p.purchasePrice)}</td>
      <td class="num">${money(p.salePrice)}</td>
      <td class="num">${stockBadge(p)}</td>
      <td class="right">
        <span class="row-actions">
          <button class="icon-btn" title="Entrée de stock" data-move-in="${p.id}">
            <svg viewBox="0 0 24 24"><path d="M11 19h2v-9h3l-4-5-4 5h3v9Z"/></svg></button>
          <button class="icon-btn" title="Sortie de stock" data-move-out="${p.id}">
            <svg viewBox="0 0 24 24"><path d="M13 5h-2v9H8l4 5 4-5h-3V5Z"/></svg></button>
          <button class="icon-btn" title="Modifier" data-edit="${p.id}">
            <svg viewBox="0 0 24 24"><path d="M3 17.2V21h3.8L17.8 10 14 6.2 3 17.2ZM20.7 7.1a1 1 0 0 0 0-1.4l-2.4-2.4a1 1 0 0 0-1.4 0L15 5.2 18.8 9l1.9-1.9Z"/></svg></button>
          <button class="icon-btn icon-btn--danger" title="Supprimer" data-del="${p.id}">
            <svg viewBox="0 0 24 24"><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12ZM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4Z"/></svg></button>
        </span>
      </td>
    </tr>`).join('')
    : `<tr><td colspan="7">${state.products.length
        ? emptyState('Aucun résultat', 'Modifiez la recherche ou les filtres.')
        : emptyState('Votre catalogue est vide', 'Cliquez sur « Nouveau produit » pour commencer.')}</td></tr>`;
}

/* ---------- mouvements ---------- */
function renderMovements() {
  const q = $('#moveSearch').value.trim().toLowerCase();
  const type = $('#moveTypeFilter').value;
  const days = Number($('#movePeriodFilter').value);
  const since = days ? Date.now() - days * 864e5 : 0;

  const rows = state.movements.filter(m => {
    if (type && m.type !== type) return false;
    if (since && new Date(m.date).getTime() < since) return false;
    if (q && !m.productName.toLowerCase().includes(q)) return false;
    return true;
  });

  $('#movementsCount').textContent = rows.length
    ? `${rows.length} mouvement${rows.length > 1 ? 's' : ''}`
    : 'Aucun mouvement sur cette période';

  $('#movementsBody').innerHTML = rows.length ? rows.slice(0, 400).map(m => `
    <tr>
      <td style="white-space:nowrap">${esc(dateLabel(m.date))}</td>
      <td class="t-name">${esc(m.productName)}</td>
      <td><span class="badge badge--${m.type}">${MOVE_LABEL[m.type] || m.type}</span></td>
      <td class="num">${m.delta > 0 ? '+' : ''}${num(m.delta)}</td>
      <td class="num">${m.unitPrice ? money(m.unitPrice * m.qty) : '—'}</td>
      <td>${m.note ? esc(m.note) : '<span class="t-sub">—</span>'}</td>
    </tr>`).join('')
    : `<tr><td colspan="6">${emptyState('Rien à afficher', 'Aucun mouvement ne correspond aux filtres.')}</td></tr>`;
}

/* ---------- caisse ---------- */
function renderPos() {
  const q = $('#posSearch').value.trim().toLowerCase();
  const list = state.products.filter(p =>
    !q || p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q)
       || (p.size || '').toLowerCase().includes(q));

  const todaySales = state.sales.filter(s => isToday(s.date));
  const revenue = todaySales.reduce((s, v) => s + v.total, 0);
  $('#salesSub').textContent = `${todaySales.length} vente${todaySales.length > 1 ? 's' : ''} aujourd'hui · ${money(revenue)}`;

  $('#posGrid').innerHTML = list.length ? list.map(p => `
    <button class="pcard ${p.photo ? 'pcard--photo' : ''}" data-add="${p.id}" ${p.qty <= 0 ? 'disabled' : ''}>
      ${p.photo ? `<img class="pcard__img" src="${p.photo}" alt="" loading="lazy">` : ''}
      <div>
        <div class="pcard__name">${esc(p.name)}</div>
        ${p.size ? `<div class="pcard__size">${esc(p.size)}</div>` : ''}
      </div>
      <div class="pcard__foot">
        <span class="pcard__price">${money(p.salePrice)}</span>
        ${stockBadge(p)}
      </div>
    </button>`).join('')
    : emptyState(state.products.length ? 'Aucun résultat' : 'Catalogue vide',
                 state.products.length ? 'Essayez une autre recherche.' : 'Ajoutez d\'abord des produits.');
}

function renderCart() {
  const box = $('#cartItems');
  if (!state.cart.length) {
    box.innerHTML = emptyState('Ticket vide', 'Touchez un produit pour l\'ajouter.');
  } else {
    box.innerHTML = state.cart.map(it => `
      <div class="citem">
        <div class="citem__main">
          <div class="citem__name">${esc(it.name)}${it.size ? ` <span class="size">${esc(it.size)}</span>` : ''}</div>
          <div class="citem__sub">${money(it.price)} × ${it.qty} = <b>${money(it.price * it.qty)}</b></div>
        </div>
        <div class="qty">
          <button data-dec="${it.productId}" aria-label="Retirer un">−</button>
          <span>${it.qty}</span>
          <button data-inc="${it.productId}" aria-label="Ajouter un">+</button>
        </div>
      </div>`).join('');
  }
  const count = state.cart.reduce((s, i) => s + i.qty, 0);
  const total = state.cart.reduce((s, i) => s + i.qty * i.price, 0);
  $('#cartCount').textContent = num(count);
  $('#cartTotal').textContent = money(total);
  $('#btnCheckout').disabled = !state.cart.length;
}

/* ---------- rapports mensuels ---------- */

// Rassemble tout ce qui s'est passé sur un mois donné (clé « 2026-07 »).
function monthReport(key) {
  const sales = state.sales.filter(s => monthKey(s.date) === key);
  const moves = state.movements.filter(m => monthKey(m.date) === key);

  // agrégation des articles vendus
  const byArticle = new Map();
  sales.forEach(s => (s.items || []).forEach(i => {
    const id = i.productId ?? (i.name + '|' + (i.size || ''));
    const row = byArticle.get(id) || { name: i.name, size: i.size || '', qty: 0, revenue: 0, cost: 0 };
    row.qty += i.qty;
    row.revenue += i.qty * i.price;
    row.cost += i.qty * (i.cost || 0);
    byArticle.set(id, row);
  }));
  const articles = [...byArticle.values()].sort((a, b) => b.revenue - a.revenue);

  const revenue = sales.reduce((s, v) => s + v.total, 0);
  const cost = articles.reduce((s, a) => s + a.cost, 0);

  // achats (entrées) regroupés par fournisseur
  const bySupplier = new Map();
  let purchases = 0;
  moves.filter(m => m.type === 'in').forEach(m => {
    const p = state.products.find(x => x.id === m.productId);
    const name = (p && p.supplier) || 'Fournisseur non précisé';
    const value = m.qty * (m.unitPrice || 0);
    purchases += value;
    const row = bySupplier.get(name) || { name, qty: 0, value: 0 };
    row.qty += m.qty; row.value += value;
    bySupplier.set(name, row);
  });

  const losses = moves.filter(m => m.type === 'out');
  const lossValue = losses.reduce((s, m) => s + m.qty * (m.unitPrice || 0), 0);

  return {
    key, sales, articles, revenue, cost, profit: revenue - cost,
    itemsSold: articles.reduce((s, a) => s + a.qty, 0),
    purchases, suppliers: [...bySupplier.values()].sort((a, b) => b.value - a.value),
    losses, lossValue
  };
}

function renderReports() {
  // mois disponibles, du plus récent au plus ancien
  const keys = [...new Set([
    ...state.sales.map(s => monthKey(s.date)),
    ...state.movements.map(m => monthKey(m.date)),
    monthKey(new Date().toISOString())
  ])].sort().reverse();

  const sel = $('#reportMonth');
  const wanted = keys.includes(sel.value) ? sel.value : keys[0];
  sel.innerHTML = keys.map(k => `<option value="${k}"${k === wanted ? ' selected' : ''}>${esc(monthLabel(k))}</option>`).join('');

  const r = monthReport(wanted);
  const marge = r.revenue ? Math.round((r.profit / r.revenue) * 100) : 0;

  $('#reportSub').textContent = r.sales.length
    ? `${r.sales.length} vente${r.sales.length > 1 ? 's' : ''} · ${num(r.itemsSold)} article${r.itemsSold > 1 ? 's' : ''} vendu${r.itemsSold > 1 ? 's' : ''}`
    : 'Aucune vente sur ce mois';

  $('#reportKpis').innerHTML = [
    kpi('', `<path d="M7 4h14l-1.5 9h-11L7 4Zm-1.6-2H2v2h2.2l2.6 12.3A2 2 0 0 0 8.8 18H20v-2H9.1l-.3-1.5h11.4L22 2H5.9Z"/>`,
        money(r.revenue), "Chiffre d'affaires"),
    kpi('warn', `<path d="M11 19h2v-9h3l-4-5-4 5h3v9Z"/>`,
        money(r.cost), 'Coût des articles vendus'),
    kpi('ok', `<path d="M3 17h2v-6H3v6Zm4 0h2V7H7v10Zm4 0h2V4h-2v13Zm4 0h2v-8h-2v8Zm4 0h2v-4h-2v4Z"/>`,
        money(r.profit), `Bénéfice · marge ${marge} %`),
    kpi('', `<path d="M11 19h2v-9h3l-4-5-4 5h3v9Z"/>`,
        money(r.purchases), 'Achats / réapprovisionnements')
  ].join('');

  $('#reportSalesBody').innerHTML = r.articles.length
    ? r.articles.map(a => `
      <tr>
        <td>
          <div class="t-name">${esc(a.name)}</div>
          ${a.size ? `<div class="t-sub"><b class="size">${esc(a.size)}</b></div>` : ''}
        </td>
        <td class="num">${num(a.qty)}</td>
        <td class="num">${money(a.revenue)}</td>
        <td class="num">${money(a.cost)}</td>
        <td class="num"><b style="color:${a.revenue - a.cost >= 0 ? 'var(--ok)' : 'var(--danger)'}">${money(a.revenue - a.cost)}</b></td>
      </tr>`).join('')
    : `<tr><td colspan="5">${emptyState('Aucune vente', 'Aucune vente enregistrée sur ' + monthLabel(wanted) + '.')}</td></tr>`;

  $('#reportPurchases').innerHTML = r.suppliers.length
    ? r.suppliers.map(s => `
      <div class="list__row">
        <div class="list__main">
          <div class="list__name">${esc(s.name)}</div>
          <div class="list__sub">${num(s.qty)} article${s.qty > 1 ? 's' : ''} entré${s.qty > 1 ? 's' : ''} en stock</div>
        </div>
        <b>${money(s.value)}</b>
      </div>`).join('')
    : emptyState('Aucun achat', 'Aucune entrée de stock sur ce mois.');

  $('#reportLosses').innerHTML = r.losses.length
    ? r.losses.slice(0, 12).map(m => `
      <div class="list__row">
        <div class="list__main">
          <div class="list__name">${esc(m.productName)}</div>
          <div class="list__sub">${esc(dateLabel(m.date))}${m.note ? ' · ' + esc(m.note) : ''}</div>
        </div>
        <span class="badge badge--out">−${num(m.qty)}</span>
      </div>`).join('') + `<div class="list__row"><div class="list__main"><b>Valeur totale des sorties</b></div><b>${money(r.lossValue)}</b></div>`
    : emptyState('Aucune perte', 'Aucune sortie de stock sur ce mois.');
}

function exportReportCsv() {
  const r = monthReport($('#reportMonth').value);
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    [`Rapport ${monthLabel(r.key)}`].map(cell).join(';'),
    '',
    ['Article', 'Contenance', 'Quantite vendue', 'Chiffre affaires', 'Cout achat', 'Benefice'].map(cell).join(';'),
    ...r.articles.map(a => [a.name, a.size, a.qty, a.revenue, a.cost, a.revenue - a.cost].map(cell).join(';')),
    '',
    ['TOTAL', '', r.itemsSold, r.revenue, r.cost, r.profit].map(cell).join(';'),
    '',
    ['Achats par fournisseur'].map(cell).join(';'),
    ['Fournisseur', 'Articles entres', 'Valeur'].map(cell).join(';'),
    ...r.suppliers.map(s => [s.name, s.qty, s.value].map(cell).join(';')),
    '',
    ['Valeur des sorties / pertes', r.lossValue].map(cell).join(';')
  ];
  download(`rapport-${r.key}-hygie-store.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
  toast('Rapport téléchargé', 'ok');
}

/* ---------- rapport imprimable / PDF ----------
   Le document est construit dans #printArea, invisible à l'écran et seul
   visible à l'impression. La tablette peut l'envoyer à une imprimante ou
   choisir « Enregistrer au format PDF » dans la même fenêtre.
------------------------------------------------------------------------ */
function buildPrintReport(key) {
  const r = monthReport(key);
  const marge = r.revenue ? Math.round((r.profit / r.revenue) * 100) : 0;
  const edite = new Date().toLocaleDateString('fr-FR',
    { day: '2-digit', month: 'long', year: 'numeric' }) + ' à ' +
    new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

  const kpi = (label, value, strong) =>
    `<div class="pr-kpi${strong ? ' pr-kpi--strong' : ''}"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;

  const ventes = r.articles.length ? `
    <table class="pr-table">
      <thead><tr>
        <th>Article</th><th class="num">Vendus</th>
        <th class="num">Chiffre d'affaires</th><th class="num">Coût d'achat</th><th class="num">Bénéfice</th>
      </tr></thead>
      <tbody>
        ${r.articles.map(a => `<tr>
          <td>${esc(a.name)}${a.size ? `<div class="pr-sub">${esc(a.size)}</div>` : ''}</td>
          <td class="num">${num(a.qty)}</td>
          <td class="num">${money(a.revenue)}</td>
          <td class="num">${money(a.cost)}</td>
          <td class="num">${money(a.revenue - a.cost)}</td>
        </tr>`).join('')}
      </tbody>
      <tfoot><tr>
        <td>TOTAL</td><td class="num">${num(r.itemsSold)}</td>
        <td class="num">${money(r.revenue)}</td><td class="num">${money(r.cost)}</td>
        <td class="num">${money(r.profit)}</td>
      </tr></tfoot>
    </table>`
    : `<p class="pr-empty">Aucune vente enregistrée sur ce mois.</p>`;

  const achats = r.suppliers.length ? `
    <table class="pr-table">
      <thead><tr><th>Fournisseur</th><th class="num">Articles entrés</th><th class="num">Valeur</th></tr></thead>
      <tbody>${r.suppliers.map(s => `<tr>
        <td>${esc(s.name)}</td><td class="num">${num(s.qty)}</td><td class="num">${money(s.value)}</td>
      </tr>`).join('')}</tbody>
      <tfoot><tr><td>TOTAL</td><td class="num"></td><td class="num">${money(r.purchases)}</td></tr></tfoot>
    </table>`
    : `<p class="pr-empty">Aucune entrée de stock sur ce mois.</p>`;

  const pertes = r.losses.length ? `
    <table class="pr-table">
      <thead><tr><th>Date</th><th>Article</th><th class="num">Quantité</th><th>Motif</th></tr></thead>
      <tbody>${r.losses.map(m => `<tr>
        <td>${esc(new Date(m.date).toLocaleDateString('fr-FR'))}</td>
        <td>${esc(m.productName)}</td>
        <td class="num">−${num(m.qty)}</td>
        <td>${esc(m.note || '—')}</td>
      </tr>`).join('')}</tbody>
      <tfoot><tr><td>TOTAL</td><td></td><td class="num"></td><td>${money(r.lossValue)}</td></tr></tfoot>
    </table>`
    : `<p class="pr-empty">Aucune sortie de stock sur ce mois.</p>`;

  return `
    <div class="pr-head">
      <div>
        <div class="pr-shop">${esc(state.settings.shopName)}</div>
        <div class="pr-title">Rapport mensuel — ${esc(monthLabel(key))}</div>
      </div>
      <div class="pr-meta">Édité le ${esc(edite)}<br>${r.sales.length} vente${r.sales.length > 1 ? 's' : ''} · ${num(r.itemsSold)} article${r.itemsSold > 1 ? 's' : ''}</div>
    </div>

    <div class="pr-kpis">
      ${kpi("Chiffre d'affaires", money(r.revenue))}
      ${kpi('Coût des articles vendus', money(r.cost))}
      ${kpi(`Bénéfice (marge ${marge} %)`, money(r.profit), true)}
      ${kpi('Achats du mois', money(r.purchases))}
    </div>

    <div class="pr-section"><h2>Détail des ventes</h2>${ventes}</div>
    <div class="pr-section"><h2>Achats par fournisseur</h2>${achats}</div>
    <div class="pr-section"><h2>Sorties et pertes</h2>${pertes}</div>

    <div class="pr-foot">
      <span>${esc(state.settings.shopName)} — rapport de gestion de stock</span>
      <span>${esc(monthLabel(key))}</span>
    </div>`;
}

function printReport(asPdf) {
  const key = $('#reportMonth').value;
  if (!key) { toast('Aucun mois à imprimer', 'err'); return; }
  $('#printArea').innerHTML = buildPrintReport(key);
  if (asPdf) toast('Choisissez « Enregistrer au format PDF » comme destination');
  // laisse le temps au navigateur d'appliquer la mise en page avant d'ouvrir la fenêtre
  setTimeout(() => window.print(), asPdf ? 700 : 120);
}

function fillSettingsForm() {
  $('#setShopName').value = state.settings.shopName;
  $('#setCurrency').value = state.settings.currency;
  $('#setMinQty').value = state.settings.defaultMinQty;

  const withPhoto = state.products.filter(p => p.photo).length;
  const info = $('#storageInfo');
  info.textContent = `${withPhoto} article${withPhoto > 1 ? 's' : ''} avec photo.`;
  if (navigator.storage && navigator.storage.estimate) {
    navigator.storage.estimate().then(({ usage }) => {
      if (typeof usage === 'number') {
        const taille = usage >= 1048576
          ? (usage / 1048576).toFixed(1) + ' Mo'
          : Math.max(1, Math.round(usage / 1024)) + ' Ko';
        info.textContent += ` Espace utilisé : ${taille}.`;
      }
    }).catch(() => {});
  }
}

/* ---------------- formulaires ---------------- */

function productForm(p = {}) {
  const catNames = [...new Set([
    ...state.categories.map(c => c.name),
    ...(p.category ? [p.category] : [])
  ])].sort((a, b) => a.localeCompare(b, 'fr'));
  const sups = [...new Set(state.products.map(x => x.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));

  return `
  <div class="photo" style="margin-bottom:18px">
    <img class="photo__preview" id="fPhotoPreview" alt="" ${p.photo ? `src="${p.photo}"` : 'hidden'}>
    <span class="photo__empty" id="fPhotoEmpty" ${p.photo ? 'hidden' : ''}>${NO_PHOTO_SVG}</span>
    <div class="photo__actions">
      <button type="button" class="btn" id="fPhotoPick">
        <svg viewBox="0 0 24 24"><path d="M9 3 7.2 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.2L15 3H9Zm3 5a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"/></svg>
        ${p.photo ? 'Changer la photo' : 'Ajouter une photo'}
      </button>
      <button type="button" class="btn" id="fPhotoClear" ${p.photo ? '' : 'hidden'}>Retirer la photo</button>
      <span class="photo__hint">Caméra de la tablette ou galerie</span>
    </div>
    <input type="file" id="fPhotoInput" accept="image/*" hidden>
  </div>

  <div class="grid-form">
    <label class="lbl span2">Nom de l'article *
      <input class="input" id="fName" type="text" value="${esc(p.name || '')}" placeholder="Ex : Parfum Oud Royal">
    </label>
    <label class="lbl">Contenance
      <input class="input" id="fSize" type="text" value="${esc(p.size || '')}" placeholder="Ex : 12 ml, 100 ml, 1 L, 500 g">
    </label>
    <label class="lbl">Code / référence
      <input class="input" id="fSku" type="text" value="${esc(p.sku || '')}" placeholder="Ex : PAR-001">
    </label>
    <label class="lbl">Catégorie
      <select class="select" id="fCategory">
        <option value="">— Sans catégorie —</option>
        ${catNames.map(c => `<option value="${esc(c)}"${c === (p.category || '') ? ' selected' : ''}>${esc(c)}</option>`).join('')}
        <option value="__new__">+ Créer une catégorie…</option>
      </select>
    </label>
    <label class="lbl">Fournisseur — chez qui c'est acheté
      <input class="input" id="fSupplier" type="text" list="supList" value="${esc(p.supplier || '')}" placeholder="Ex : Dubaï Cosmetics">
      <datalist id="supList">${sups.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    </label>
    <label class="lbl">Prix payé au fournisseur
      <input class="input" id="fSupPrice" type="number" min="0" step="0.01" inputmode="decimal" value="${p.supplierPrice ?? ''}" placeholder="Ex : 18">
    </label>
    <label class="lbl">Devise du fournisseur
      <select class="select" id="fSupCurrency">
        ${CURRENCIES.map(c => `<option value="${c.code}"${c.code === (p.supplierCurrency || 'EUR') ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}
      </select>
    </label>
    <label class="lbl">Prix d'achat (${esc(state.settings.currency)})
      <input class="input" id="fBuy" type="number" min="0" step="1" inputmode="decimal" value="${p.purchasePrice ?? 0}">
    </label>
    <label class="lbl">Prix de vente (${esc(state.settings.currency)})
      <input class="input" id="fSell" type="number" min="0" step="1" inputmode="decimal" value="${p.salePrice ?? 0}">
    </label>
    <label class="lbl">Quantité en stock
      <input class="input" id="fQty" type="number" min="0" step="1" inputmode="numeric" value="${p.qty ?? 0}">
    </label>
    <label class="lbl">Seuil d'alerte
      <input class="input" id="fMin" type="number" min="0" step="1" inputmode="numeric" value="${p.minQty ?? state.settings.defaultMinQty}">
    </label>
    <label class="lbl span2">Unité de comptage du stock — comment vous comptez les quantités
      <input class="input" id="fUnit" type="text" value="${esc(p.unit || 'pcs')}" placeholder="pcs, flacon, carton, pack…">
    </label>
  </div>`;
}

function openProductModal(product) {
  const editing = !!product;
  openModal({
    title: editing ? "Modifier l'article" : 'Nouvel article',
    body: productForm(product || {}),
    submitLabel: editing ? 'Enregistrer' : "Ajouter l'article",
    onSubmit: async () => {
      const name = $('#fName').value.trim();
      if (!name) { toast("Le nom de l'article est obligatoire", 'err'); $('#fName').focus(); return; }

      // une catégorie saisie à la volée est créée avant l'enregistrement
      let category = $('#fCategory').value;
      const fresh = $('#fNewCat');
      if (fresh && fresh.value.trim()) {
        category = fresh.value.trim();
        if (!state.categories.some(c => c.name.toLowerCase() === category.toLowerCase())) {
          await DB.add('categories', { name: category, createdAt: new Date().toISOString() });
        }
      }
      if (category === '__new__') category = '';

      const preview = $('#fPhotoPreview');
      const data = {
        name,
        photo: preview.hidden ? '' : preview.src,
        size: $('#fSize').value.trim(),
        sku: $('#fSku').value.trim(),
        supplier: $('#fSupplier').value.trim(),
        supplierPrice: Math.max(0, Number($('#fSupPrice').value) || 0),
        supplierCurrency: $('#fSupCurrency').value,
        category,
        purchasePrice: Math.max(0, Number($('#fBuy').value) || 0),
        salePrice: Math.max(0, Number($('#fSell').value) || 0),
        qty: Math.max(0, Math.round(Number($('#fQty').value) || 0)),
        minQty: Math.max(0, Math.round(Number($('#fMin').value) || 0)),
        unit: $('#fUnit').value.trim() || 'pcs',
        updatedAt: new Date().toISOString()
      };

      if (editing) {
        // on enregistre la fiche en gardant l'ancienne quantité, puis on passe
        // par un mouvement « correction » pour garder l'historique cohérent
        const newQty = data.qty;
        await DB.put('products', { ...product, ...data, qty: product.qty });
        if (newQty !== product.qty) {
          await DB.applyMovement({
            productId: product.id, type: 'adjust', qty: newQty,
            note: 'Correction depuis la fiche produit'
          });
        }
        toast('Produit modifié', 'ok');
      } else {
        const initialQty = data.qty;
        data.qty = 0;
        data.createdAt = new Date().toISOString();
        const id = await DB.add('products', data);
        if (initialQty > 0) {
          await DB.applyMovement({
            productId: id, type: 'in', qty: initialQty,
            unitPrice: data.purchasePrice, note: 'Stock initial'
          });
        }
        toast('Article ajouté', 'ok');
      }
      closeModal();
      await refresh();
    }
  });

  // photo : sélection, compression, aperçu, retrait
  const preview = $('#fPhotoPreview'), placeholder = $('#fPhotoEmpty'), clearBtn = $('#fPhotoClear');
  const showPhoto = (src) => {
    preview.src = src; preview.hidden = false;
    placeholder.hidden = true; clearBtn.hidden = false;
    $('#fPhotoPick').lastChild.textContent = ' Changer la photo ';
  };

  $('#fPhotoPick').onclick = () => $('#fPhotoInput').click();
  $('#fPhotoInput').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('Ce fichier n\'est pas une image', 'err'); return; }
    try {
      showPhoto(await compressPhoto(file));
      toast('Photo ajoutée', 'ok');
    } catch (err) {
      toast('Photo illisible : ' + err.message, 'err');
    }
  };
  clearBtn.onclick = () => {
    preview.removeAttribute('src'); preview.hidden = true;
    placeholder.hidden = false; clearBtn.hidden = true;
    $('#fPhotoPick').lastChild.textContent = ' Ajouter une photo ';
  };

  // « + Créer une catégorie… » fait apparaître un champ de saisie
  $('#fCategory').addEventListener('change', (e) => {
    if (e.target.value !== '__new__' || $('#fNewCat')) return;
    const box = document.createElement('label');
    box.className = 'lbl';
    box.innerHTML = `Nom de la nouvelle catégorie
      <input class="input" id="fNewCat" type="text" placeholder="Ex : Parfums">`;
    e.target.closest('.lbl').after(box);
    $('#fNewCat').focus();
  });
}

function openMovementModal(type, presetId) {
  const isIn = type === 'in';
  const options = state.products.map(p =>
    `<option value="${p.id}"${String(p.id) === String(presetId) ? ' selected' : ''}>${esc(p.name)}${p.size ? ' ' + esc(p.size) : ''} — ${num(p.qty)} ${esc(p.unit || '')}</option>`).join('');

  if (!state.products.length) { toast('Ajoutez d\'abord un produit', 'err'); return; }

  openModal({
    title: isIn ? 'Entrée de stock' : 'Sortie de stock',
    body: `
      <div class="grid-form">
        <label class="lbl span2">Produit
          <select class="select" id="mProduct">${options}</select>
        </label>
        <label class="lbl">Quantité *
          <input class="input" id="mQty" type="number" min="1" step="1" inputmode="numeric" value="1">
        </label>
        <label class="lbl">Prix unitaire (${esc(state.settings.currency)})
          <input class="input" id="mPrice" type="number" min="0" step="1" inputmode="decimal" value="0">
        </label>
        <label class="lbl span2">Date de l'opération
          <input class="input" id="mDate" type="datetime-local" value="${localNow()}">
        </label>
        <label class="lbl span2">Motif / note
          <input class="input" id="mNote" type="text" placeholder="${isIn ? 'Ex : Livraison fournisseur' : 'Ex : Produit cassé, périmé, offert…'}">
        </label>
      </div>
      <p class="hint" id="mHint" style="margin:14px 0 0"></p>`,
    submitLabel: isIn ? 'Valider l\'entrée' : 'Valider la sortie',
    onSubmit: async () => {
      const productId = Number($('#mProduct').value);
      const qty = Math.round(Number($('#mQty').value) || 0);
      if (qty <= 0) { toast('Quantité invalide', 'err'); return; }
      const p = state.products.find(x => x.id === productId);
      if (!isIn && qty > p.qty) { toast(`Stock insuffisant : ${num(p.qty)} disponible(s)`, 'err'); return; }
      const when = fromLocalInput($('#mDate').value);

      await DB.applyMovement({
        productId, type, qty,
        unitPrice: Math.max(0, Number($('#mPrice').value) || 0),
        note: $('#mNote').value.trim(),
        date: when
      });

      // une opération antidatée tomberait hors du filtre de période :
      // on élargit l'affichage pour que l'utilisateur la voie bien apparaître
      const days = Number($('#movePeriodFilter').value);
      if (when && days && new Date(when).getTime() < Date.now() - days * 864e5) {
        $('#movePeriodFilter').value = '0';
      }
      toast(isIn ? 'Entrée enregistrée' : 'Sortie enregistrée', 'ok');
      closeModal();
      await refresh();
    }
  });

  // pré-remplit le prix et affiche le stock résultant
  const sync = () => {
    const p = state.products.find(x => x.id === Number($('#mProduct').value));
    if (!p) return;
    const qty = Math.round(Number($('#mQty').value) || 0);
    const after = isIn ? p.qty + qty : Math.max(0, p.qty - qty);
    $('#mHint').innerHTML = `Stock actuel : <b>${num(p.qty)}</b> ${esc(p.unit || '')} → après opération : <b>${num(after)}</b> ${esc(p.unit || '')}`;
  };
  const initial = state.products.find(x => x.id === Number($('#mProduct').value));
  if (initial) $('#mPrice').value = isIn ? (initial.purchasePrice || 0) : (initial.salePrice || 0);
  $('#mProduct').addEventListener('change', () => {
    const p = state.products.find(x => x.id === Number($('#mProduct').value));
    if (p) $('#mPrice').value = isIn ? (p.purchasePrice || 0) : (p.salePrice || 0);
    sync();
  });
  $('#mQty').addEventListener('input', sync);
  sync();
}

/* ---------------- panier ---------------- */

function addToCart(productId) {
  const p = state.products.find(x => x.id === productId);
  if (!p) return;
  const line = state.cart.find(i => i.productId === productId);
  const inCart = line ? line.qty : 0;
  if (inCart + 1 > p.qty) { toast(`Stock insuffisant : ${num(p.qty)} disponible(s)`, 'err'); return; }
  if (line) line.qty++;
  else state.cart.push({ productId, name: p.name, size: p.size || '', price: p.salePrice, qty: 1 });
  renderCart();
}
function changeQty(productId, delta) {
  const line = state.cart.find(i => i.productId === productId);
  if (!line) return;
  const p = state.products.find(x => x.id === productId);
  const next = line.qty + delta;
  if (next <= 0) state.cart = state.cart.filter(i => i.productId !== productId);
  else if (p && next > p.qty) { toast(`Stock insuffisant : ${num(p.qty)} disponible(s)`, 'err'); return; }
  else line.qty = next;
  renderCart();
}

function doCheckout() {
  if (!state.cart.length) return;
  const total = state.cart.reduce((s, i) => s + i.qty * i.price, 0);
  const count = state.cart.reduce((s, i) => s + i.qty, 0);
  openModal({
    title: 'Encaisser la vente',
    body: `<div class="summary">
        ${state.cart.map(i => `<div style="display:flex;justify-content:space-between;gap:12px">
          <span>${esc(i.name)}${i.size ? ' ' + esc(i.size) : ''} × ${i.qty}</span><b>${money(i.price * i.qty)}</b></div>`).join('')}
        <div style="display:flex;justify-content:space-between;gap:12px;margin-top:10px;padding-top:10px;border-top:1px solid var(--line)">
          <span><b>Total (${count} article${count > 1 ? 's' : ''})</b></span>
          <b style="font-size:19px">${money(total)}</b></div>
      </div>
      <label class="lbl" style="margin-top:16px">Date de la vente
        <input class="input" id="saleDate" type="datetime-local" value="${localNow()}">
      </label>
      <p class="hint" style="margin:14px 0 0">Le stock des articles sera mis à jour automatiquement.</p>`,
    submitLabel: 'Confirmer',
    onSubmit: async () => {
      await DB.checkout(state.cart.map(i => {
        const p = state.products.find(x => x.id === i.productId);
        return {
          productId: i.productId, name: i.name, size: i.size || '',
          price: i.price, qty: i.qty,
          cost: p ? (p.purchasePrice || 0) : 0   // figé pour le calcul du bénéfice
        };
      }), fromLocalInput($('#saleDate').value));
      state.cart = [];
      closeModal();
      toast(`Vente encaissée · ${money(total)}`, 'ok');
      await refresh();
    }
  });
}

function showSalesHistory() {
  const today = state.sales.filter(s => isToday(s.date));
  openModal({
    title: "Ventes d'aujourd'hui",
    body: today.length ? `
      <div class="stack">
        ${today.map(s => `<div class="summary">
          <div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:6px">
            <b>Vente #${s.id}</b><span>${esc(new Date(s.date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }))}</span>
          </div>
          ${s.items.map(i => `<div style="display:flex;justify-content:space-between;gap:12px;color:var(--muted);font-size:13.5px">
            <span>${esc(i.name)}${i.size ? ' ' + esc(i.size) : ''} × ${i.qty}</span><span>${money(i.price * i.qty)}</span></div>`).join('')}
          <div style="display:flex;justify-content:space-between;margin-top:8px;padding-top:8px;border-top:1px solid var(--line)">
            <b>Total</b><b>${money(s.total)}</b></div>
        </div>`).join('')}
        <div class="summary" style="background:var(--brand-soft);border-color:#BFE6DA">
          <div style="display:flex;justify-content:space-between"><b>Recette du jour</b>
          <b style="font-size:19px">${money(today.reduce((a, s) => a + s.total, 0))}</b></div>
        </div>
      </div>` : emptyState('Aucune vente', "Aucune vente enregistrée aujourd'hui.")
  });
}

/* ---------------- sauvegarde / export ---------------- */

function download(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const stamp = () => new Date().toISOString().slice(0, 10);

async function exportJson() {
  const data = await DB.exportAll();
  download(`sauvegarde-hygie-store-${stamp()}.json`, JSON.stringify(data, null, 2), 'application/json');
  toast('Sauvegarde téléchargée', 'ok');
}

function exportCsv() {
  const head = ['Nom', 'Contenance', 'Code', 'Categorie', 'Fournisseur', 'Prix fournisseur', 'Devise',
                'Unite', 'Prix achat', 'Prix vente', 'Stock', 'Seuil alerte', 'Valeur stock'];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = state.products.map(p => [
    p.name, p.size, p.sku, p.category, p.supplier, p.supplierPrice || '', p.supplierPrice ? (p.supplierCurrency || 'EUR') : '',
    p.unit, p.purchasePrice, p.salePrice, p.qty, p.minQty, p.qty * (p.purchasePrice || 0)
  ].map(cell).join(';'));
  // BOM = accents corrects à l'ouverture dans Excel
  download(`produits-hygie-store-${stamp()}.csv`, '﻿' + [head.map(cell).join(';'), ...lines].join('\r\n'), 'text/csv');
  toast('Export Excel téléchargé', 'ok');
}

const SEED = [
  ['Parfum Oud Royal', '100 ml', 'PAR-001', 'Parfums', 'Dubaï Cosmetics', 18000, 32000, 12, 4, 'flacon'],
  ['Parfum Oud Royal', '12 ml', 'PAR-001S', 'Parfums', 'Dubaï Cosmetics', 3500, 7000, 20, 6, 'flacon'],
  ['Eau de toilette Fleur', '50 ml', 'PAR-002', 'Parfums', 'Dubaï Cosmetics', 9000, 16000, 8, 5, 'flacon'],
  ['Déodorant spray', '150 ml', 'PAR-003', 'Parfums', 'Sodima Libreville', 1800, 3500, 3, 8, 'pcs'],
  ['Gel hydroalcoolique', '500 ml', 'HYG-001', 'Hygiène des mains', 'Sodima Libreville', 2500, 4000, 24, 6, 'pcs'],
  ['Savon liquide antibactérien', '1 L', 'HYG-002', 'Hygiène des mains', 'Sodima Libreville', 3200, 5000, 12, 5, 'pcs'],
  ['Masques chirurgicaux', 'boîte de 50', 'PRO-010', 'Protection', 'Medipharm Gabon', 3000, 5500, 8, 10, 'boîte'],
  ['Gants nitrile M', 'boîte de 100', 'PRO-011', 'Protection', 'Medipharm Gabon', 6500, 10000, 5, 6, 'boîte'],
  ['Papier hygiénique', 'pack de 12', 'MEN-020', 'Ménage', 'Marché Mont-Bouët', 4000, 6500, 30, 8, 'pack'],
  ['Eau de javel', '2 L', 'MEN-021', 'Ménage', 'Marché Mont-Bouët', 1200, 2000, 40, 10, 'pcs'],
  ['Crème hydratante corps', '400 ml', 'SOI-030', 'Soins', 'Dubaï Cosmetics', 4500, 8000, 15, 6, 'pcs'],
  ['Coton-tiges', '300 pcs', 'SOI-031', 'Soins', 'Marché Mont-Bouët', 700, 1500, 3, 10, 'boîte'],
  ['Lingettes désinfectantes', '80 lingettes', 'SOI-032', 'Soins', 'Sodima Libreville', 1800, 3000, 15, 6, 'paquet']
];

async function seed() {
  const now = new Date().toISOString();

  // les catégories d'abord, pour qu'elles apparaissent sur le tableau de bord
  for (const name of [...new Set(SEED.map(r => r[3]))]) {
    if (!state.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      await DB.add('categories', { name, createdAt: now });
    }
  }

  for (const [name, size, sku, category, supplier, purchasePrice, salePrice, qty, minQty, unit] of SEED) {
    if (state.products.some(p => p.sku === sku)) continue;
    const id = await DB.add('products', {
      name, size, sku, category, supplier, purchasePrice, salePrice, qty: 0, minQty, unit,
      createdAt: now, updatedAt: now
    });
    await DB.applyMovement({ productId: id, type: 'in', qty, unitPrice: purchasePrice, note: 'Stock initial' });
  }
  toast('Articles d\'exemple chargés', 'ok');
  await refresh();
}

/* ---------------- navigation ---------------- */

function goto(view) {
  state.view = view;
  $$('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + view));
  $$('.nav__item').forEach(b => b.classList.toggle('is-active', b.dataset.view === view));
  window.scrollTo({ top: 0 });
  location.hash = '#/' + view;
}

/* ---------------- événements ---------------- */

function bind() {
  $('#nav').addEventListener('click', e => {
    const b = e.target.closest('.nav__item');
    if (b) goto(b.dataset.view);
  });

  document.addEventListener('click', async (e) => {
    const t = e.target;

    const gotoBtn = t.closest('[data-goto]');
    if (gotoBtn) return goto(gotoBtn.dataset.goto);

    if (t.closest('[data-close]')) return closeModal();

    const add = t.closest('[data-add]');
    if (add) return addToCart(Number(add.dataset.add));

    const inc = t.closest('[data-inc]');
    if (inc) return changeQty(Number(inc.dataset.inc), +1);
    const dec = t.closest('[data-dec]');
    if (dec) return changeQty(Number(dec.dataset.dec), -1);

    const edit = t.closest('[data-edit]');
    if (edit) return openProductModal(state.products.find(p => p.id === Number(edit.dataset.edit)));

    const mIn = t.closest('[data-move-in]');
    if (mIn) return openMovementModal('in', mIn.dataset.moveIn);
    const mOut = t.closest('[data-move-out]');
    if (mOut) return openMovementModal('out', mOut.dataset.moveOut);
    const restock = t.closest('[data-restock]');
    if (restock) { goto('movements'); return openMovementModal('in', restock.dataset.restock); }

    // agrandir la photo d'un article
    const ph = t.closest('[data-photo]');
    if (ph) {
      const p = state.products.find(x => x.id === Number(ph.dataset.photo));
      return openModal({ title: p.name, body: `<img class="lightbox" src="${p.photo}" alt="${esc(p.name)}">` });
    }

    // catégories
    const tile = t.closest('[data-cat]');
    if (tile) return showCategory(tile.dataset.cat);
    if (t.closest('#tileAddCat') || t.closest('#btnNewCategory') || t.closest('#btnNewCategory2')) {
      return openCategoryModal(null);
    }
    const catEdit = t.closest('[data-cat-edit]');
    if (catEdit) return openCategoryModal(state.categories.find(c => c.id === Number(catEdit.dataset.catEdit)));
    const catDel = t.closest('[data-cat-del]');
    if (catDel) {
      const c = state.categories.find(x => x.id === Number(catDel.dataset.catDel));
      const n = catStats(c.name).count;
      return confirmDialog('Supprimer la catégorie',
        n === 0 ? `« ${c.name} » sera supprimée.`
        : n === 1 ? `« ${c.name} » sera supprimée. L'article de cette catégorie ne sera pas supprimé : il passera simplement « sans catégorie ».`
        : `« ${c.name} » sera supprimée. Les ${n} articles de cette catégorie ne seront pas supprimés : ils passeront simplement « sans catégorie ».`,
        'Supprimer',
        async () => { await DB.deleteCategory(c.id); toast('Catégorie supprimée', 'ok'); await refresh(); });
    }

    const del = t.closest('[data-del]');
    if (del) {
      const p = state.products.find(x => x.id === Number(del.dataset.del));
      return confirmDialog("Supprimer l'article",
        `« ${p.name} » sera supprimé définitivement. Son historique de mouvements est conservé.`,
        'Supprimer',
        async () => {
          await DB.del('products', p.id);
          state.cart = state.cart.filter(i => i.productId !== p.id);
          toast('Article supprimé', 'ok');
          await refresh();
        });
    }
  });

  // filtres
  ['#productSearch', '#categoryFilter', '#supplierFilter', '#stockFilter']
    .forEach(s => $(s).addEventListener('input', renderProducts));
  ['#moveSearch', '#moveTypeFilter', '#movePeriodFilter'].forEach(s => $(s).addEventListener('input', renderMovements));
  $('#posSearch').addEventListener('input', renderPos);
  $('#reportMonth').addEventListener('change', renderReports);
  $('#btnExportReport').onclick = exportReportCsv;
  $('#btnPrintReport').onclick = () => printReport(false);
  $('#btnPdfReport').onclick = () => printReport(true);

  // actions principales
  $('#btnNewProduct').onclick = () => openProductModal(null);
  $('#btnMoveIn').onclick = () => openMovementModal('in');
  $('#btnMoveOut').onclick = () => openMovementModal('out');
  $('#btnCheckout').onclick = doCheckout;
  $('#btnSalesHistory').onclick = showSalesHistory;
  $('#btnClearCart').onclick = () => { state.cart = []; renderCart(); };

  // réglages
  $('#btnSaveSettings').onclick = async () => {
    const s = {
      shopName: $('#setShopName').value.trim() || 'Hygie Store',
      currency: $('#setCurrency').value.trim() || 'FCFA',
      defaultMinQty: Math.max(0, Math.round(Number($('#setMinQty').value) || 0))
    };
    await DB.saveSettings(s);
    toast('Réglages enregistrés', 'ok');
    await refresh();
  };
  $('#btnExportJson').onclick = exportJson;
  $('#btnExportCsv').onclick = exportCsv;
  $('#btnImportJson').onclick = () => $('#importFile').click();
  $('#importFile').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    try {
      const data = JSON.parse(await file.text());
      confirmDialog('Restaurer la sauvegarde',
        `Les données actuelles seront remplacées par le contenu de « ${file.name} » (${(data.products || []).length} produits).`,
        'Restaurer',
        async () => {
          await DB.importAll(data);
          state.cart = [];
          toast('Sauvegarde restaurée', 'ok');
          await refresh();
          goto('dashboard');
        });
    } catch (err) {
      toast(err.message || 'Fichier illisible', 'err');
    }
  };
  $('#btnSeed').onclick = seed;
  $('#btnReset').onclick = () => confirmDialog('Tout effacer',
    'Tous les produits, mouvements et ventes seront définitivement supprimés de cette tablette. Cette action est irréversible.',
    'Tout effacer',
    async () => { await DB.resetAll(); state.cart = []; toast('Données effacées', 'ok'); await refresh(); goto('dashboard'); });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
    if (e.key === 'Enter' && !$('#modal').hidden && e.target.tagName === 'INPUT' && modalOnSubmit) {
      e.preventDefault(); modalOnSubmit();
    }
  });
}

/* ---------------- démarrage ---------------- */

(async function start() {
  bind();
  try {
    await DB.open();
    await refresh();
  } catch (err) {
    toast('Impossible d\'ouvrir la base locale : ' + err.message, 'err');
  }
  const hash = (location.hash || '').replace('#/', '');
  if (['dashboard', 'products', 'movements', 'sales', 'reports', 'settings'].includes(hash)) goto(hash);

  // mode hors connexion (ignoré si la page est ouverte en file://)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
