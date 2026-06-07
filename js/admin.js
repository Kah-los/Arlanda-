/**
 * KINVARA — Admin Console
 * --------------------------------------------------------------------------
 * Lightweight admin shell: session gate, product/order table rendering,
 * modal-based CRUD against the in-memory catalogue (ready to be swapped for
 * authenticated calls to the Laravel admin API), and store settings forms.
 *
 * Real integration points (Laravel):
 *   POST /api/admin/login            — issue session / Sanctum token
 *   GET  /api/admin/products         — paginated product list
 *   POST /api/admin/products         — create
 *   PUT  /api/admin/products/{id}    — update
 *   DELETE /api/admin/products/{id}  — remove
 *   GET  /api/admin/orders           — order queue + status updates
 *   PUT  /api/admin/settings         — store configuration
 * -------------------------------------------------------------------------- */

(function () {
  'use strict';

  const SESSION_KEY = 'kinvara.admin.session';

  const AdminSession = {
    isActive() { return sessionStorage.getItem(SESSION_KEY) === '1'; },
    start() { sessionStorage.setItem(SESSION_KEY, '1'); },
    end() { sessionStorage.removeItem(SESSION_KEY); }
  };

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ----------------------------------------------------------------------
   * Toast (mirrors the storefront's, scoped here so admin pages stand alone)
   * -------------------------------------------------------------------- */
  const Toast = (function () {
    let stack;
    function ensure() {
      if (!stack) {
        stack = document.createElement('div');
        stack.className = 'toast-stack';
        stack.setAttribute('role', 'status');
        stack.setAttribute('aria-live', 'polite');
        document.body.appendChild(stack);
      }
      return stack;
    }
    return {
      show(msg, icon) {
        const el = document.createElement('div');
        el.className = 'toast';
        el.innerHTML = `<span aria-hidden="true">${icon || '✦'}</span><span>${escapeHtml(msg)}</span>`;
        ensure().appendChild(el);
        setTimeout(() => el.remove(), 4000);
      }
    };
  })();

  /* ----------------------------------------------------------------------
   * Modal helper — single reusable overlay for admin CRUD forms
   * -------------------------------------------------------------------- */
  function buildModalHost() {
    let overlay = document.querySelector('[data-admin-modal-overlay]');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.className = 'drawer-overlay';
    overlay.setAttribute('data-admin-modal-overlay', '');
    overlay.style.display = 'flex';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.innerHTML = `<div class="auth-card" style="text-align:left; max-width: 520px; width: 92vw;" data-admin-modal-body></div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
    return overlay;
  }
  function openModal(html) {
    const overlay = buildModalHost();
    overlay.querySelector('[data-admin-modal-body]').innerHTML = html;
    overlay.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    return overlay;
  }
  function closeModal() {
    const overlay = document.querySelector('[data-admin-modal-overlay]');
    if (!overlay) return;
    overlay.classList.remove('is-open');
    document.body.style.overflow = '';
  }

  /* ======================================================================
   * Login page
   * ==================================================================== */
  function pageLogin() {
    const form = document.querySelector('[data-admin-login]');
    if (!form) return;
    if (AdminSession.isActive()) {
      // Already signed in — head straight to the dashboard.
      window.location.replace('dashboard.html');
      return;
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Signing in…';
      setTimeout(() => {
        AdminSession.start();
        window.location.href = 'dashboard.html';
      }, 650);
    });
  }

  /* ----------------------------------------------------------------------
   * Shared admin chrome — guards every internal admin page
   * -------------------------------------------------------------------- */
  function guardAndWireShell() {
    const shell = document.querySelector('.admin-shell');
    if (!shell) return false;
    if (!AdminSession.isActive()) {
      window.location.replace('login.html');
      return false;
    }
    const logout = document.querySelector('[data-admin-logout]');
    if (logout) logout.addEventListener('click', (e) => {
      e.preventDefault();
      AdminSession.end();
      window.location.href = 'login.html';
    });
    return true;
  }

  /* ======================================================================
   * Dashboard
   * ==================================================================== */
  async function pageDashboard() {
    const root = document.querySelector('[data-admin-dashboard]');
    if (!root) return;

    const products = await KinvaraAPI.getProducts({});
    const orders = await KinvaraAPI.getOrders();
    const revenue = orders.reduce((sum, o) => sum + o.total, 0);
    const lowStock = products.filter(p => p.stock < 12).length;

    const stats = [
      { label: 'Revenue (30 days)', value: KinvaraAPI.formatPrice(revenue), delta: '+12.4% vs. previous period', down: false },
      { label: 'Orders Placed', value: String(orders.length * 18), delta: '+6.1% week over week', down: false },
      { label: 'Catalogue Size', value: String(products.length), delta: `${lowStock} pieces low on stock`, down: lowStock > 0 },
      { label: 'Avg. Rating', value: (products.reduce((s, p) => s + p.rating, 0) / products.length).toFixed(2), delta: '+0.1 vs. last quarter', down: false }
    ];
    root.querySelector('[data-stat-grid]').innerHTML = stats.map(s => `
      <div class="stat-card"><span>${escapeHtml(s.label)}</span><strong>${escapeHtml(s.value)}</strong><span class="delta ${s.down ? 'is-down' : ''}">${escapeHtml(s.delta)}</span></div>`).join('');

    const statusMap = { processing: ['Processing', 'is-processing'], 'in-transit': ['In Transit', 'is-transit'], delivered: ['Delivered', 'is-delivered'], cancelled: ['Cancelled', 'is-cancelled'] };
    const recentOrders = root.querySelector('[data-recent-orders]');
    if (recentOrders) {
      recentOrders.innerHTML = orders.slice(0, 5).map(o => {
        const [label, cls] = statusMap[o.status];
        return `<tr><td>${escapeHtml(o.id)}</td><td>${escapeHtml(o.date)}</td><td>${o.items.length} item${o.items.length === 1 ? '' : 's'}</td><td><span class="status-pill ${cls}">${label}</span></td><td>${KinvaraAPI.formatPrice(o.total)}</td></tr>`;
      }).join('');
    }

    const topProducts = root.querySelector('[data-top-products]');
    if (topProducts) {
      const ranked = products.slice().sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount).slice(0, 5);
      topProducts.innerHTML = ranked.map(p => `<tr><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.categoryName)}</td><td>${p.rating.toFixed(1)} ★ (${p.reviewCount})</td><td>${KinvaraAPI.formatPrice(p.price)}</td></tr>`).join('');
    }
  }

  /* ======================================================================
   * Products management
   * ==================================================================== */
  async function pageProducts() {
    const root = document.querySelector('[data-admin-products]');
    if (!root) return;

    let products = await KinvaraAPI.getProducts({});
    const tbody = root.querySelector('[data-product-table-body]');
    const countEl = root.querySelector('[data-product-count]');
    const searchInput = root.querySelector('[data-admin-product-search]');
    let query = '';

    function render() {
      const filtered = query
        ? products.filter(p => p.name.toLowerCase().includes(query) || p.sku.toLowerCase().includes(query) || p.categoryName.toLowerCase().includes(query))
        : products;
      countEl.textContent = `${filtered.length} of ${products.length} pieces`;
      tbody.innerHTML = filtered.map(p => `
        <tr data-row="${escapeHtml(p.id)}">
          <td><strong style="color: var(--color-text-light)">${escapeHtml(p.name)}</strong><div style="font-size:0.74rem;color:var(--color-text-faint)">${escapeHtml(p.sku)}</div></td>
          <td>${escapeHtml(p.categoryName)}</td>
          <td>${KinvaraAPI.formatPrice(p.price)}${p.onSale ? ' <span style="color:var(--color-gold-soft);font-size:0.74rem">(sale)</span>' : ''}</td>
          <td>${p.stock}</td>
          <td>${p.rating.toFixed(1)} ★</td>
          <td class="row-actions">
            <button data-edit="${escapeHtml(p.id)}">Edit</button>
            <button class="danger" data-delete="${escapeHtml(p.id)}">Delete</button>
          </td>
        </tr>`).join('');

      tbody.querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', () => openProductForm(products.find(p => p.id === btn.getAttribute('data-edit')))));
      tbody.querySelectorAll('[data-delete]').forEach(btn => btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-delete');
        const product = products.find(p => p.id === id);
        if (!confirm(`Remove "${product.name}" from the catalogue? This cannot be undone.`)) return;
        products = products.filter(p => p.id !== id);
        render();
        Toast.show(`${product.name} removed from the catalogue`, '✓');
      }));
    }

    function openProductForm(product) {
      const isEdit = !!product;
      const categories = KinvaraAPI.CATEGORIES;
      openModal(`
        <h3 style="margin-bottom: var(--space-md)">${isEdit ? 'Edit Piece' : 'Add New Piece'}</h3>
        <form data-product-form style="display:grid; gap: var(--space-md);">
          <div class="field"><label for="pf-name">Name</label><input id="pf-name" required value="${isEdit ? escapeHtml(product.name) : ''}"></div>
          <div class="form-grid">
            <div class="field"><label for="pf-category">Category</label>
              <select id="pf-category">${categories.map(c => `<option value="${c.slug}" ${isEdit && product.category === c.slug ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
            </div>
            <div class="field"><label for="pf-price">Price (GH₵)</label><input id="pf-price" type="number" min="0" step="5" required value="${isEdit ? product.price : ''}"></div>
            <div class="field"><label for="pf-stock">Stock quantity</label><input id="pf-stock" type="number" min="0" required value="${isEdit ? product.stock : 20}"></div>
            <div class="field"><label for="pf-sku">SKU</label><input id="pf-sku" required value="${isEdit ? escapeHtml(product.sku) : 'KIN-NEW-' + Math.floor(1000 + Math.random() * 9000)}"></div>
          </div>
          <div class="field"><label for="pf-desc">Description</label><textarea id="pf-desc">${isEdit ? escapeHtml(product.description) : ''}</textarea></div>
          <div style="display:flex; justify-content:flex-end; gap: var(--space-2xs);">
            <button type="button" class="btn btn-ghost" data-modal-cancel>Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Piece'}</button>
          </div>
        </form>`);

      const overlay = document.querySelector('[data-admin-modal-overlay]');
      overlay.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
      overlay.querySelector('[data-product-form]').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = overlay.querySelector('#pf-name').value.trim();
        const categorySlug = overlay.querySelector('#pf-category').value;
        const cat = categories.find(c => c.slug === categorySlug);
        const payload = {
          name,
          category: categorySlug,
          categoryName: cat.name,
          price: Number(overlay.querySelector('#pf-price').value) || 0,
          stock: Number(overlay.querySelector('#pf-stock').value) || 0,
          sku: overlay.querySelector('#pf-sku').value.trim(),
          description: overlay.querySelector('#pf-desc').value.trim()
        };
        if (isEdit) {
          Object.assign(product, payload);
          Toast.show(`${name} updated`, '✓');
        } else {
          products.unshift(Object.assign({
            id: 'new-' + Date.now().toString(36),
            slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            compareAtPrice: null, onSale: false, isNew: true, rating: 0, reviewCount: 0,
            texture: null, length: null, colorways: [], glyph: name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase(),
            highlights: [], careGuide: []
          }, payload));
          Toast.show(`${name} added to the catalogue`, '✓');
        }
        closeModal();
        render();
      });
    }

    root.querySelector('[data-add-product]').addEventListener('click', () => openProductForm(null));
    if (searchInput) searchInput.addEventListener('input', () => { query = searchInput.value.trim().toLowerCase(); render(); });

    render();
  }

  /* ======================================================================
   * Orders management
   * ==================================================================== */
  async function pageOrders() {
    const root = document.querySelector('[data-admin-orders]');
    if (!root) return;

    const orders = await KinvaraAPI.getOrders();
    const tbody = root.querySelector('[data-order-table-body]');
    const statusMap = { processing: ['Processing', 'is-processing'], 'in-transit': ['In Transit', 'is-transit'], delivered: ['Delivered', 'is-delivered'], cancelled: ['Cancelled', 'is-cancelled'] };
    const STATUSES = Object.keys(statusMap);

    function render() {
      tbody.innerHTML = orders.map(o => {
        const [label, cls] = statusMap[o.status];
        return `<tr>
          <td><strong style="color:var(--color-text-light)">${escapeHtml(o.id)}</strong></td>
          <td>${escapeHtml(o.date)}</td>
          <td>${o.items.length} item${o.items.length === 1 ? '' : 's'}</td>
          <td>${KinvaraAPI.formatPrice(o.total)}</td>
          <td><span class="status-pill ${cls}">${label}</span></td>
          <td class="row-actions">
            <select data-status-select="${escapeHtml(o.id)}" aria-label="Update status for order ${escapeHtml(o.id)}" style="background: var(--surface-panel); color: var(--color-text-light); border: 1px solid var(--surface-border); border-radius: var(--radius-sm); padding: 0.4rem 0.6rem; font-size: 0.76rem;">
              ${STATUSES.map(s => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${statusMap[s][0]}</option>`).join('')}
            </select>
            <button data-view-order="${escapeHtml(o.id)}">View</button>
          </td>
        </tr>`;
      }).join('');

      tbody.querySelectorAll('[data-status-select]').forEach(sel => sel.addEventListener('change', () => {
        const id = sel.getAttribute('data-status-select');
        const order = orders.find(o => o.id === id);
        order.status = sel.value;
        render();
        Toast.show(`Order ${id} marked as ${statusMap[sel.value][0]}`, '✓');
      }));
      tbody.querySelectorAll('[data-view-order]').forEach(btn => btn.addEventListener('click', () => {
        const order = orders.find(o => o.id === btn.getAttribute('data-view-order'));
        openModal(`
          <h3 style="margin-bottom: 4px;">Order ${escapeHtml(order.id)}</h3>
          <p class="lede" style="margin-bottom: var(--space-md);">${escapeHtml(order.date)} · ${KinvaraAPI.formatPrice(order.total)} · <span class="status-pill ${statusMap[order.status][1]}">${statusMap[order.status][0]}</span></p>
          <div style="display:grid; gap: 8px; margin-bottom: var(--space-md);">
            ${order.items.map(it => `<div class="cart-item-meta">${escapeHtml(it.name)} — ${KinvaraAPI.formatPrice(it.price)}</div>`).join('')}
          </div>
          <div style="display:flex; justify-content:flex-end;"><button class="btn btn-ghost" data-modal-cancel>Close</button></div>`);
        document.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
      }));
    }

    render();
  }

  /* ======================================================================
   * Settings
   * ==================================================================== */
  function pageSettings() {
    const root = document.querySelector('[data-admin-settings]');
    if (!root) return;
    root.querySelectorAll('form[data-settings-form]').forEach(form => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        Toast.show('Settings saved successfully', '✓');
      });
    });
  }

  /* ======================================================================
   * Boot
   * ==================================================================== */
  document.addEventListener('DOMContentLoaded', () => {
    const page = document.body.getAttribute('data-admin-page');

    if (page === 'login') {
      pageLogin();
      return;
    }

    if (!guardAndWireShell()) return;

    // Highlight active sidebar link
    document.querySelectorAll('.admin-nav-link').forEach(link => {
      if (link.getAttribute('data-admin-link') === page) link.classList.add('is-active');
    });

    switch (page) {
      case 'dashboard': pageDashboard(); break;
      case 'products': pageProducts(); break;
      case 'orders': pageOrders(); break;
      case 'settings': pageSettings(); break;
      default: break;
    }
  });
})();
