/* ============================================================
   Hygie Store — couche de données (IndexedDB)
   Tout est stocké localement dans la tablette : aucun serveur,
   aucun compte, aucun abonnement.
   ============================================================ */

const DB = (() => {
  const NAME = 'hygie-store';
  const VERSION = 3;
  let _db = null;

  function open() {
    if (_db) return Promise.resolve(_db);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);

      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        const tr = e.target.transaction;

        if (!db.objectStoreNames.contains('products')) {
          const s = db.createObjectStore('products', { keyPath: 'id', autoIncrement: true });
          s.createIndex('name', 'name');
          s.createIndex('category', 'category');
        }
        if (!db.objectStoreNames.contains('movements')) {
          const s = db.createObjectStore('movements', { keyPath: 'id', autoIncrement: true });
          s.createIndex('date', 'date');
          s.createIndex('productId', 'productId');
        }
        if (!db.objectStoreNames.contains('sales')) {
          const s = db.createObjectStore('sales', { keyPath: 'id', autoIncrement: true });
          s.createIndex('date', 'date');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }

        // v2 : catégories créées par l'utilisateur
        if (!db.objectStoreNames.contains('categories')) {
          const s = db.createObjectStore('categories', { keyPath: 'id', autoIncrement: true });
          s.createIndex('name', 'name');

          // reprise des catégories déjà saisies librement sur les produits
          if (e.oldVersion >= 1) {
            tr.objectStore('products').getAll().onsuccess = (ev) => {
              const seen = new Set();
              (ev.target.result || []).forEach(p => {
                const n = (p.category || '').trim();
                if (n && !seen.has(n.toLowerCase())) {
                  seen.add(n.toLowerCase());
                  s.add({ name: n, createdAt: new Date().toISOString() });
                }
              });
            };
          }
        }

        // v3 : fichier clients
        if (!db.objectStoreNames.contains('customers')) {
          const s = db.createObjectStore('customers', { keyPath: 'id', autoIncrement: true });
          s.createIndex('name', 'name');
          s.createIndex('code', 'code');
        }
      };

      req.onsuccess = () => { _db = req.result; resolve(_db); };
      req.onerror = () => reject(req.error);
    });
  }

  /* --- primitives --- */
  function tx(store, mode) {
    return open().then(db => db.transaction(store, mode).objectStore(store));
  }
  function wrap(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  const all = (store) => tx(store, 'readonly').then(s => wrap(s.getAll()));
  const get = (store, key) => tx(store, 'readonly').then(s => wrap(s.get(key)));
  const put = (store, value) => tx(store, 'readwrite').then(s => wrap(s.put(value)));
  const add = (store, value) => tx(store, 'readwrite').then(s => wrap(s.add(value)));
  const del = (store, key) => tx(store, 'readwrite').then(s => wrap(s.delete(key)));
  const clear = (store) => tx(store, 'readwrite').then(s => wrap(s.clear()));

  /* --- réglages --- */
  const DEFAULT_SETTINGS = {
    shopName: 'Hygie Store',
    currency: 'FCFA',
    defaultMinQty: 5
  };

  async function getSettings() {
    const row = await get('meta', 'settings');
    return Object.assign({}, DEFAULT_SETTINGS, row ? row.value : {});
  }
  function saveSettings(value) {
    return put('meta', { key: 'settings', value });
  }

  /* --- opérations métier --------------------------------------------------
     Un mouvement et la quantité du produit doivent toujours bouger ensemble :
     on les écrit dans une seule transaction pour ne jamais désynchroniser.
     type : 'in' | 'out' | 'sale' | 'adjust'
  ------------------------------------------------------------------------ */
  function applyMovement({ productId, type, qty, unitPrice = 0, note = '', saleId = null, date = null }) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(['products', 'movements'], 'readwrite');
      const products = t.objectStore('products');
      const movements = t.objectStore('movements');
      const when = date || new Date().toISOString();
      let newQty = null;

      products.get(productId).onsuccess = (e) => {
        const p = e.target.result;
        if (!p) { t.abort(); reject(new Error('Produit introuvable')); return; }

        const delta = (type === 'in') ? qty
                    : (type === 'adjust') ? (qty - p.qty)
                    : -qty;

        newQty = Math.max(0, p.qty + delta);
        p.qty = newQty;
        p.updatedAt = new Date().toISOString();
        products.put(p);

        movements.add({
          productId,
          productName: p.name,
          type,
          qty: Math.abs(type === 'adjust' ? delta : qty),
          delta,
          unitPrice,
          note,
          saleId,
          date: when
        });
      };

      t.oncomplete = () => resolve(newQty);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transaction annulée'));
    }));
  }

  /* Encaisse une vente : décrémente chaque produit + journalise le ticket. */
  function checkout(items, when = null, customer = null) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(['products', 'movements', 'sales'], 'readwrite');
      const products = t.objectStore('products');
      const movements = t.objectStore('movements');
      const sales = t.objectStore('sales');
      const date = when || new Date().toISOString();
      const client = customer || {};
      const total = items.reduce((s, i) => s + i.qty * i.price, 0);
      // le coût est figé au moment de la vente : le bénéfice reste juste même
      // si le prix d'achat du produit change plus tard
      const cost = items.reduce((s, i) => s + i.qty * (i.cost || 0), 0);
      let saleId = null;

      sales.add({
        date, items, total, cost,
        customerId: client.id ?? null,
        customerName: client.name || '',
        customerChannel: client.channel || ''
      }).onsuccess = (e) => {
        saleId = e.target.result;

        items.forEach(item => {
          products.get(item.productId).onsuccess = (ev) => {
            const p = ev.target.result;
            if (!p) return;
            p.qty = Math.max(0, p.qty - item.qty);
            p.updatedAt = new Date().toISOString();
            products.put(p);
            movements.add({
              productId: item.productId,
              productName: item.name,
              type: 'sale',
              qty: item.qty,
              delta: -item.qty,
              unitPrice: item.price,
              note: 'Vente #' + saleId,
              saleId,
              date
            });
          };
        });
      };

      t.oncomplete = () => resolve({ saleId, total });
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transaction annulée'));
    }));
  }

  /* --- sauvegarde / restauration --- */
  async function exportAll() {
    const [products, movements, sales, categories, customers, settings] = await Promise.all([
      all('products'), all('movements'), all('sales'), all('categories'), all('customers'), getSettings()
    ]);
    return {
      app: 'hygie-store',
      version: VERSION,
      exportedAt: new Date().toISOString(),
      settings, products, movements, sales, categories, customers
    };
  }

  async function importAll(data) {
    if (!data || data.app !== 'hygie-store') {
      throw new Error("Ce fichier n'est pas une sauvegarde Hygie Store");
    }
    const db = await open();
    await new Promise((resolve, reject) => {
      const t = db.transaction(['products', 'movements', 'sales', 'categories', 'customers', 'meta'], 'readwrite');
      ['products', 'movements', 'sales', 'categories', 'customers'].forEach(name => {
        const store = t.objectStore(name);
        store.clear();
        (data[name] || []).forEach(row => store.put(row));
      });
      if (data.settings) t.objectStore('meta').put({ key: 'settings', value: data.settings });
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  }

  async function resetAll() {
    await Promise.all([clear('products'), clear('movements'), clear('sales'),
                       clear('categories'), clear('customers')]);
  }

  /* --- catégories -------------------------------------------------------
     Le nom de la catégorie est recopié sur chaque produit : renommer ou
     supprimer une catégorie doit donc mettre les produits à jour aussi.
  ---------------------------------------------------------------------- */
  function updateProductsCategory(oldName, newName) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction('products', 'readwrite');
      const store = t.objectStore('products');
      store.getAll().onsuccess = (e) => {
        (e.target.result || []).forEach(p => {
          if (p.category === oldName) { p.category = newName; store.put(p); }
        });
      };
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    }));
  }

  async function renameCategory(id, newName) {
    const cat = await get('categories', id);
    if (!cat) return;
    await put('categories', { ...cat, name: newName });
    await updateProductsCategory(cat.name, newName);
  }

  async function deleteCategory(id) {
    const cat = await get('categories', id);
    if (!cat) return;
    await del('categories', id);
    await updateProductsCategory(cat.name, '');
  }

  return { open, all, get, put, add, del, clear, getSettings, saveSettings,
           applyMovement, checkout, exportAll, importAll, resetAll,
           renameCategory, deleteCategory, DEFAULT_SETTINGS };
})();
