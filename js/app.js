/**
 * KINVARA — Application Layer
 * --------------------------------------------------------------------------
 * Handles navigation chrome, cart state (persisted to localStorage ahead of
 * a real session on the Laravel backend), toast notifications, scroll
 * reveals and per-page rendering. Organised as small modules attached to a
 * single `Kinvara` namespace to stay dependency-free and CDN-friendly.
 * -------------------------------------------------------------------------- */

(function () {
  'use strict';

  const STORAGE_KEYS = { cart: 'kinvara.cart.v1', wishlist: 'kinvara.wishlist.v1' };

  /* ======================================================================
   * Storage helpers
   * ==================================================================== */
  const Store = {
    read(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) {
        return fallback;
      }
    },
    write(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
    }
  };

  /* ======================================================================
   * Cart — persisted to localStorage; ready to POST /api/cart on change
   * ==================================================================== */
  const Cart = (function () {
    let items = Store.read(STORAGE_KEYS.cart, []);
    const listeners = new Set();

    function persist() {
      Store.write(STORAGE_KEYS.cart, items);
      listeners.forEach(fn => fn(items));
      // Integration point: KinvaraAPI could POST the cart snapshot here.
    }

    function lineKey(productId, variant) {
      return `${productId}::${variant && variant.color || ''}::${variant && variant.length || ''}`;
    }

    return {
      subscribe(fn) { listeners.add(fn); fn(items); return () => listeners.delete(fn); },
      getItems() { return items.slice(); },
      count() { return items.reduce((sum, i) => sum + i.qty, 0); },
      subtotal() { return items.reduce((sum, i) => sum + i.qty * i.price, 0); },

      add(product, variant, qty) {
        qty = qty || 1;
        const key = lineKey(product.id, variant);
        const existing = items.find(i => i.key === key);
        if (existing) {
          existing.qty += qty;
        } else {
          items.push({
            key,
            productId: product.id,
            slug: product.slug,
            name: product.name,
            glyph: product.glyph,
            price: product.price,
            color: variant && variant.color || null,
            length: variant && variant.length || null,
            qty
          });
        }
        items = items.slice();
        persist();
      },

      updateQty(key, qty) {
        const line = items.find(i => i.key === key);
        if (!line) return;
        line.qty = Math.max(1, Math.min(99, qty));
        items = items.slice();
        persist();
      },

      remove(key) {
        items = items.filter(i => i.key !== key);
        persist();
      },

      clear() {
        items = [];
        persist();
      }
    };
  })();

  /* ======================================================================
   * Wishlist — simple id set persisted to localStorage
   * ==================================================================== */
  const Wishlist = (function () {
    let ids = new Set(Store.read(STORAGE_KEYS.wishlist, []));
    const listeners = new Set();

    function persist() {
      Store.write(STORAGE_KEYS.wishlist, Array.from(ids));
      listeners.forEach(fn => fn(ids));
    }

    return {
      subscribe(fn) { listeners.add(fn); fn(ids); return () => listeners.delete(fn); },
      has(id) { return ids.has(id); },
      toggle(id) {
        if (ids.has(id)) ids.delete(id); else ids.add(id);
        persist();
        return ids.has(id);
      },
      all() { return Array.from(ids); }
    };
  })();

  /* ======================================================================
   * Toast notifications
   * ==================================================================== */
  const Toast = (function () {
    let stack;
    function ensureStack() {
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
      show(message, icon) {
        const el = document.createElement('div');
        el.className = 'toast';
        el.innerHTML = `<span aria-hidden="true">${icon || '✦'}</span><span>${message}</span>`;
        ensureStack().appendChild(el);
        setTimeout(() => el.remove(), 4000);
      }
    };
  })();

  /* ======================================================================
   * Chrome — header, mobile nav, cart drawer, scroll state, reveals
   * ==================================================================== */
  function initHeader() {
    const header = document.querySelector('.site-header');
    if (!header) return;
    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    const toggle = header.querySelector('.nav-toggle');
    const links = header.querySelector('.nav-links');
    if (toggle && links) {
      toggle.addEventListener('click', () => {
        const open = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', String(!open));
        links.classList.toggle('is-open', !open);
      });
      links.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
        toggle.setAttribute('aria-expanded', 'false');
        links.classList.remove('is-open');
      }));
    }
  }

  function initReveals() {
    const targets = document.querySelectorAll('[data-reveal]');
    if (!targets.length) return;
    if (!('IntersectionObserver' in window)) {
      targets.forEach(t => t.classList.add('is-visible'));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.18, rootMargin: '0px 0px -8% 0px' });
    targets.forEach(t => io.observe(t));
  }

  function initLoader() {
    const loader = document.querySelector('.page-loader');
    if (!loader) return;
    const hide = () => loader.classList.add('is-hidden');
    if (document.readyState === 'complete') {
      setTimeout(hide, 320);
    } else {
      window.addEventListener('load', () => setTimeout(hide, 320));
    }
    // Safety net in case load stalls (e.g. slow CDN for three.js)
    setTimeout(hide, 2600);
  }

  function initSmoothAnchors() {
    document.querySelectorAll('a[href^="#"]').forEach(a => {
      const id = a.getAttribute('href');
      if (id.length < 2) return;
      const target = document.querySelector(id);
      if (!target) return;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  /* ----------------------------------------------------------------------
   * Cart drawer — lightweight slide-over synced with the persisted cart
   * -------------------------------------------------------------------- */
  function buildDrawer() {
    const overlay = document.createElement('div');
    overlay.className = 'drawer-overlay';
    const drawer = document.createElement('aside');
    drawer.className = 'cart-drawer';
    drawer.setAttribute('aria-label', 'Shopping cart');
    drawer.innerHTML = `
      <div class="drawer-head">
        <h3>Your Selection</h3>
        <button class="icon-btn" data-drawer-close aria-label="Close cart">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 2L14 14M14 2L2 14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="drawer-body" data-drawer-body></div>
      <div class="drawer-foot">
        <div class="summary-row total"><span>Subtotal</span><span data-drawer-subtotal>GH₵ 0.00</span></div>
        <a class="btn btn-primary btn-block" href="cart.html">View Cart</a>
        <a class="btn btn-block" href="checkout.html">Checkout</a>
      </div>`;
    document.body.appendChild(overlay);
    document.body.appendChild(drawer);

    function close() {
      overlay.classList.remove('is-open');
      drawer.classList.remove('is-open');
      document.body.style.overflow = '';
    }
    function open() {
      overlay.classList.add('is-open');
      drawer.classList.add('is-open');
      document.body.style.overflow = 'hidden';
    }
    overlay.addEventListener('click', close);
    drawer.querySelector('[data-drawer-close]').addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

    function render(items) {
      const body = drawer.querySelector('[data-drawer-body]');
      const subtotalEl = drawer.querySelector('[data-drawer-subtotal]');
      if (!items.length) {
        body.innerHTML = `<div class="cart-empty"><div class="glyph">✦</div><p>Your selection is empty.</p><a class="btn btn-sm" href="products.html">Browse the Collection</a></div>`;
      } else {
        body.innerHTML = items.map(line => `
          <div class="cart-item" data-key="${escapeAttr(line.key)}">
            <div class="cart-item-media" aria-hidden="true">${escapeHtml(line.glyph || '✦')}</div>
            <div class="cart-item-info">
              <h3>${escapeHtml(line.name)}</h3>
              <p class="cart-item-meta">${[line.color, line.length].filter(Boolean).join(' · ') || 'Standard'} · Qty ${line.qty}</p>
              <button class="cart-item-remove" data-remove="${escapeAttr(line.key)}">Remove</button>
            </div>
            <div class="cart-item-total"><span class="price">${KinvaraAPI.formatPrice(line.price * line.qty)}</span></div>
          </div>`).join('');
      }
      subtotalEl.textContent = KinvaraAPI.formatPrice(Cart.subtotal());
      body.querySelectorAll('[data-remove]').forEach(btn => {
        btn.addEventListener('click', () => Cart.remove(btn.getAttribute('data-remove')));
      });
    }

    Cart.subscribe(render);
    return { open, close };
  }

  /* ----------------------------------------------------------------------
   * Header cart badge + drawer trigger wiring
   * -------------------------------------------------------------------- */
  function initCartChrome() {
    const badge = document.querySelectorAll('[data-cart-count]');
    Cart.subscribe(items => {
      const count = items.reduce((sum, i) => sum + i.qty, 0);
      badge.forEach(el => {
        el.textContent = String(count);
        el.style.display = count > 0 ? 'flex' : 'none';
      });
    });

    const triggers = document.querySelectorAll('[data-cart-trigger]');
    if (!triggers.length) return;
    let drawer;
    triggers.forEach(btn => btn.addEventListener('click', (e) => {
      e.preventDefault();
      if (!drawer) drawer = buildDrawer();
      drawer.open();
    }));
  }

  /* ======================================================================
   * Markup builders — shared product card / star renderer
   * ==================================================================== */
  function starMarkup(rating) {
    const full = Math.round(rating);
    let out = '';
    for (let i = 0; i < 5; i++) out += i < full ? '★' : '☆';
    return out;
  }

  function productCardMarkup(p, opts) {
    opts = opts || {};
    const wished = Wishlist.has(p.id);
    return `
    <article class="product-card" data-product-id="${escapeAttr(p.id)}">
      <a href="product-detail.html?slug=${encodeURIComponent(p.slug)}" class="product-media" style="--media-a: hsla(${(hashCode(p.id) % 60) + 30}, 70%, 55%, 0.18); --media-b: hsla(${(hashCode(p.slug) % 360)}, 45%, 32%, 0.5);" aria-label="${escapeAttr(p.name)}">
        <span class="glyph" aria-hidden="true">${escapeHtml(p.glyph)}</span>
        <span class="product-flags">
          ${p.isNew ? '<span class="flag">New In</span>' : ''}
          ${p.onSale ? '<span class="flag flag-sale">Sale</span>' : ''}
        </span>
      </a>
      <button class="wishlist-toggle ${wished ? 'is-active' : ''}" data-wishlist="${escapeAttr(p.id)}" aria-pressed="${wished}" aria-label="Save ${escapeAttr(p.name)} to wishlist">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 21s-7.5-4.7-10-9.3C.5 8.4 2.4 5 6 5c2 0 3.6 1 6 3.4C14.4 6 16 5 18 5c3.6 0 5.5 3.4 4 6.7C19.5 16.3 12 21 12 21Z" stroke="currentColor" stroke-width="1.4"/></svg>
      </button>
      <div class="product-quickadd">
        <button class="btn btn-primary btn-block btn-sm" data-quickadd="${escapeAttr(p.id)}">Add to Cart — ${KinvaraAPI.formatPrice(p.price)}</button>
      </div>
      <div class="product-info">
        <span class="product-cat">${escapeHtml(p.categoryName)}${p.length ? ' · ' + p.length : ''}</span>
        <h3><a href="product-detail.html?slug=${encodeURIComponent(p.slug)}">${escapeHtml(p.name)}</a></h3>
        <div class="product-rating"><span class="stars" aria-hidden="true">${starMarkup(p.rating)}</span><span>${p.rating.toFixed(1)} (${p.reviewCount})</span></div>
        <div class="product-price-row">
          <span class="price">${KinvaraAPI.formatPrice(p.price)}</span>
          ${p.compareAtPrice ? `<span class="price-old">${KinvaraAPI.formatPrice(p.compareAtPrice)}</span>` : ''}
        </div>
      </div>
    </article>`;
  }

  function wireProductGrid(root) {
    root.querySelectorAll('[data-quickadd]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        const id = btn.getAttribute('data-quickadd');
        const product = await KinvaraAPI.getProduct(id);
        if (!product) return;
        Cart.add(product, product.colorways[0] ? { color: product.colorways[0].name, length: product.length } : null, 1);
        Toast.show(`${product.name} added to your selection`, '✓');
      });
    });
    root.querySelectorAll('[data-wishlist]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const id = btn.getAttribute('data-wishlist');
        const active = Wishlist.toggle(id);
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
        Toast.show(active ? 'Saved to your wishlist' : 'Removed from wishlist', active ? '♥' : '✦');
      });
    });
  }

  function hashCode(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) hash = (hash << 5) - hash + str.charCodeAt(i) | 0;
    return Math.abs(hash);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function escapeAttr(str) { return escapeHtml(str); }

  /* ======================================================================
   * Page: Home
   * ==================================================================== */
  async function pageHome() {
    const catGrid = document.querySelector('[data-category-grid]');
    if (catGrid) {
      catGrid.innerHTML = KinvaraAPI.CATEGORIES.map((c, i) => `
        <a class="category-card" data-reveal data-reveal-delay="${(i % 4) + 1}" style="--cat-glow: ${c.glow}" href="products.html?category=${encodeURIComponent(c.slug)}">
          <span class="cat-index">0${i + 1}</span>
          <h3>${escapeHtml(c.name)}</h3>
          <p>${escapeHtml(c.tagline)}</p>
          <span class="cat-arrow">Explore <svg width="16" height="10" viewBox="0 0 16 10" fill="none" aria-hidden="true"><path d="M1 5h13M9 1l5 4-5 4" stroke="currentColor" stroke-width="1.3"/></svg></span>
        </a>`).join('');
    }

    const featuredGrid = document.querySelector('[data-featured-grid]');
    if (featuredGrid) {
      const products = await KinvaraAPI.getProducts({ sort: 'rating' });
      featuredGrid.innerHTML = products.slice(0, 8).map(p => productCardMarkup(p)).join('');
      wireProductGrid(featuredGrid);
    }

    const testimonialGrid = document.querySelector('[data-testimonial-grid]');
    if (testimonialGrid) {
      const testimonials = await KinvaraAPI.getTestimonials();
      testimonialGrid.innerHTML = testimonials.map((t, i) => `
        <div class="testimonial-card" data-reveal data-reveal-delay="${(i % 4) + 1}">
          <span class="stars" aria-hidden="true">${starMarkup(t.rating)}</span>
          <blockquote>“${escapeHtml(t.quote)}”</blockquote>
          <cite>${escapeHtml(t.author)}</cite>
        </div>`).join('');
    }

    initReveals();
  }

  /* ======================================================================
   * Page: Products / catalogue
   * ==================================================================== */
  async function pageProducts() {
    const grid = document.querySelector('[data-product-grid]');
    if (!grid) return;
    const params = new URLSearchParams(location.search);
    const state = {
      category: params.get('category') || '',
      q: params.get('q') || '',
      sort: 'featured',
      page: 1
    };
    const PAGE_SIZE = 9;

    const chips = document.querySelectorAll('[data-filter-chip]');
    const searchInput = document.querySelector('[data-product-search]');
    const sortSelect = document.querySelector('[data-product-sort]');
    const resultMeta = document.querySelector('[data-result-meta]');
    const pagination = document.querySelector('[data-pagination]');

    if (searchInput) searchInput.value = state.q;

    function syncChips() {
      chips.forEach(chip => {
        const val = chip.getAttribute('data-filter-chip');
        chip.classList.toggle('is-active', val === (state.category || 'all'));
      });
    }

    async function refresh() {
      const all = await KinvaraAPI.getProducts({ category: state.category || undefined, q: state.q || undefined, sort: state.sort });
      const totalPages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
      state.page = Math.min(state.page, totalPages);
      const slice = all.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);

      grid.innerHTML = slice.length
        ? slice.map(p => productCardMarkup(p)).join('')
        : `<div class="cart-empty" style="grid-column: 1 / -1"><div class="glyph">✦</div><p>No pieces match your filters yet — try a different search or category.</p></div>`;
      wireProductGrid(grid);

      if (resultMeta) {
        const cat = KinvaraAPI.CATEGORIES.find(c => c.slug === state.category);
        resultMeta.textContent = `${all.length} piece${all.length === 1 ? '' : 's'}${cat ? ' in ' + cat.name : ''}${state.q ? ` for “${state.q}”` : ''}`;
      }

      if (pagination) {
        if (totalPages <= 1) {
          pagination.innerHTML = '';
        } else {
          let html = '';
          for (let i = 1; i <= totalPages; i++) {
            html += `<button class="${i === state.page ? 'is-active' : ''}" data-page="${i}" aria-current="${i === state.page}">${i}</button>`;
          }
          pagination.innerHTML = html;
          pagination.querySelectorAll('[data-page]').forEach(btn => btn.addEventListener('click', () => {
            state.page = parseInt(btn.getAttribute('data-page'), 10);
            refresh();
            grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }));
        }
      }
    }

    chips.forEach(chip => chip.addEventListener('click', () => {
      const val = chip.getAttribute('data-filter-chip');
      state.category = val === 'all' ? '' : val;
      state.page = 1;
      syncChips();
      refresh();
    }));

    if (searchInput) {
      let debounce;
      searchInput.addEventListener('input', () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          state.q = searchInput.value;
          state.page = 1;
          refresh();
        }, 240);
      });
    }

    if (sortSelect) {
      sortSelect.addEventListener('change', () => {
        state.sort = sortSelect.value;
        state.page = 1;
        refresh();
      });
    }

    syncChips();
    refresh();
  }

  /* ======================================================================
   * Page: Product detail
   * ==================================================================== */
  async function pageProductDetail() {
    const root = document.querySelector('[data-product-detail]');
    if (!root) return;
    const params = new URLSearchParams(location.search);
    const slug = params.get('slug');
    const product = slug ? await KinvaraAPI.getProduct(slug) : null;

    if (!product) {
      root.innerHTML = `<div class="cart-empty"><div class="glyph">✦</div><p>We couldn't find that piece. It may have sold out or moved.</p><a class="btn" href="products.html">Back to the Collection</a></div>`;
      return;
    }

    document.title = `${product.name} — KINVARA`;
    const crumbCat = root.querySelector('[data-crumb-category]');
    if (crumbCat) {
      crumbCat.textContent = product.categoryName;
      crumbCat.setAttribute('href', `products.html?category=${encodeURIComponent(product.category)}`);
    }
    const crumbName = root.querySelector('[data-crumb-name]');
    if (crumbName) crumbName.textContent = product.name;

    root.querySelector('[data-pd-category]').textContent = product.categoryName;
    root.querySelector('[data-pd-title]').textContent = product.name;
    root.querySelector('[data-pd-price]').textContent = KinvaraAPI.formatPrice(product.price);
    const oldPriceEl = root.querySelector('[data-pd-price-old]');
    if (product.compareAtPrice) {
      oldPriceEl.textContent = KinvaraAPI.formatPrice(product.compareAtPrice);
      oldPriceEl.style.display = '';
    } else {
      oldPriceEl.style.display = 'none';
    }
    root.querySelector('[data-pd-stars]').innerHTML = starMarkup(product.rating);
    root.querySelector('[data-pd-rating-text]').textContent = `${product.rating.toFixed(1)} · ${product.reviewCount} reviews · SKU ${product.sku}`;
    root.querySelector('[data-pd-desc]').textContent = product.description;

    // Highlights
    const hl = root.querySelector('[data-pd-highlights]');
    if (hl) hl.innerHTML = product.highlights.map(h => `<li>✦ ${escapeHtml(h)}</li>`).join('');

    // Variant state
    const variant = { color: product.colorways[0] ? product.colorways[0].name : null, length: product.length || null };

    const colorGroup = root.querySelector('[data-pd-colors]');
    if (colorGroup) {
      const wrap = colorGroup;
      if (product.colorways.length) {
        wrap.style.display = '';
        colorGroup.innerHTML = product.colorways.map((c, i) => `
          <button type="button" class="swatch ${i === 0 ? 'is-active' : ''}" style="background:${c.hex}" data-color="${escapeAttr(c.name)}" aria-label="${escapeAttr(c.name)}" aria-pressed="${i === 0}"></button>`).join('');
        colorGroup.querySelectorAll('[data-color]').forEach(btn => btn.addEventListener('click', () => {
          colorGroup.querySelectorAll('[data-color]').forEach(b => { b.classList.remove('is-active'); b.setAttribute('aria-pressed', 'false'); });
          btn.classList.add('is-active');
          btn.setAttribute('aria-pressed', 'true');
          variant.color = btn.getAttribute('data-color');
          const label = root.querySelector('[data-pd-color-label]');
          if (label) label.textContent = variant.color;
          if (window.KinvaraScene && window.KinvaraScene.setColor) {
            window.KinvaraScene.setColor(btn.style.background);
          }
        }));
        const label = root.querySelector('[data-pd-color-label]');
        if (label) label.textContent = variant.color;
      } else {
        wrap.style.display = 'none';
      }
    }

    const lengthGroup = root.querySelector('[data-pd-lengths]');
    if (lengthGroup) {
      const wrap = lengthGroup.closest('.option-group');
      const lengths = ['12"', '16"', '20"', '24"', '28"'];
      if (product.length) {
        wrap.style.display = '';
        lengthGroup.innerHTML = lengths.map(l => `<button type="button" class="pill ${l === product.length ? 'is-active' : ''}" data-length="${l}">${l}</button>`).join('');
        lengthGroup.querySelectorAll('[data-length]').forEach(btn => btn.addEventListener('click', () => {
          lengthGroup.querySelectorAll('[data-length]').forEach(b => b.classList.remove('is-active'));
          btn.classList.add('is-active');
          variant.length = btn.getAttribute('data-length');
        }));
      } else {
        wrap.style.display = 'none';
      }
    }

    // Quantity stepper
    const qtyInput = root.querySelector('[data-pd-qty]');
    root.querySelector('[data-qty-decrease]').addEventListener('click', () => {
      qtyInput.value = Math.max(1, parseInt(qtyInput.value || '1', 10) - 1);
    });
    root.querySelector('[data-qty-increase]').addEventListener('click', () => {
      qtyInput.value = Math.min(99, parseInt(qtyInput.value || '1', 10) + 1);
    });

    // Add to cart / wishlist
    root.querySelector('[data-pd-add]').addEventListener('click', () => {
      const qty = Math.max(1, parseInt(qtyInput.value || '1', 10));
      Cart.add(product, variant, qty);
      Toast.show(`${product.name} added to your selection`, '✓');
    });
    const wishBtn = root.querySelector('[data-pd-wishlist]');
    function syncWish() {
      const active = Wishlist.has(product.id);
      wishBtn.classList.toggle('is-active', active);
      wishBtn.setAttribute('aria-pressed', String(active));
      wishBtn.querySelector('span').textContent = active ? 'Saved to Wishlist' : 'Add to Wishlist';
    }
    wishBtn.addEventListener('click', () => { Wishlist.toggle(product.id); syncWish(); Toast.show(Wishlist.has(product.id) ? 'Saved to your wishlist' : 'Removed from wishlist', Wishlist.has(product.id) ? '♥' : '✦'); });
    syncWish();

    // Spec table
    const specTable = root.querySelector('[data-pd-specs]');
    if (specTable) {
      const rows = [
        ['SKU', product.sku],
        ['Category', product.categoryName],
        product.texture ? ['Texture', product.texture] : null,
        product.length ? ['Length', product.length] : null,
        product.colorways.length ? ['Available Shades', product.colorways.map(c => c.name).join(', ')] : null,
        ['Origin', 'Ethically sourced, hand-finished'],
        ['Availability', `${product.stock} in stock`]
      ].filter(Boolean);
      specTable.innerHTML = rows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join('');
    }

    // Care guide
    const careEl = root.querySelector('[data-pd-care]');
    if (careEl) {
      careEl.innerHTML = product.careGuide.map((step, i) => `
        <div class="feature-item"><span class="num">0${i + 1}</span><div><h4>${escapeHtml(step.title)}</h4><p>${escapeHtml(step.body)}</p></div></div>`).join('');
    }

    // Reviews
    const reviews = await KinvaraAPI.getReviews(product.id);
    const reviewCountEl = root.querySelector('[data-pd-review-count]');
    if (reviewCountEl) reviewCountEl.textContent = `(${product.reviewCount})`;
    const summaryEl = root.querySelector('[data-pd-review-summary]');
    if (summaryEl) {
      const dist = [5, 4, 3, 2, 1].map(star => {
        const count = reviews.filter(r => r.rating === star).length;
        const pct = reviews.length ? Math.round((count / reviews.length) * 100) : 0;
        return `<div class="review-bar-row"><span>${star}★</span><div class="review-bar-track"><div class="review-bar-fill" style="width:${pct}%"></div></div><span>${pct}%</span></div>`;
      }).join('');
      summaryEl.innerHTML = `
        <div><div class="review-score">${product.rating.toFixed(1)}</div><div class="stars" aria-hidden="true">${starMarkup(product.rating)}</div><p style="margin:6px 0 0;color:var(--color-text-faint);font-size:0.8rem">${product.reviewCount} verified reviews</p></div>
        <div class="review-bars">${dist}</div>`;
    }
    const reviewListEl = root.querySelector('[data-pd-reviews]');
    if (reviewListEl) {
      reviewListEl.innerHTML = reviews.map(r => `
        <div class="review-card">
          <header>
            <div><h4>${escapeHtml(r.title)}</h4><span class="review-meta">${escapeHtml(r.author)}${r.verified ? ' · Verified Purchase' : ''} · ${escapeHtml(r.date)}</span></div>
            <span class="stars" aria-hidden="true">${starMarkup(r.rating)}</span>
          </header>
          <p>${escapeHtml(r.body)}</p>
        </div>`).join('') || '<p class="lede">Be the first to review this piece.</p>';
    }

    // Tabs
    const tabBtns = root.querySelectorAll('.tab-btn');
    const tabPanels = root.querySelectorAll('.tab-panel');
    tabBtns.forEach(btn => btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('is-active'));
      tabPanels.forEach(p => p.classList.remove('is-active'));
      btn.classList.add('is-active');
      document.getElementById(btn.getAttribute('aria-controls')).classList.add('is-active');
    }));

    // Related
    const relatedTrack = root.querySelector('[data-pd-related]');
    if (relatedTrack) {
      const related = await KinvaraAPI.getRelated(product, 6);
      relatedTrack.innerHTML = related.map(p => productCardMarkup(p)).join('');
      wireProductGrid(relatedTrack);
    }

    // 3D viewer
    if (window.KinvaraScene && window.KinvaraScene.mountProductViewer) {
      window.KinvaraScene.mountProductViewer(root.querySelector('[data-pd-stage]'), product);
    }

    initReveals();
  }

  /* ======================================================================
   * Page: Cart
   * ==================================================================== */
  function pageCart() {
    const listEl = document.querySelector('[data-cart-list]');
    if (!listEl) return;
    const summaryEls = {
      subtotal: document.querySelector('[data-cart-subtotal]'),
      shipping: document.querySelector('[data-cart-shipping]'),
      total: document.querySelector('[data-cart-total]'),
      count: document.querySelector('[data-cart-item-count]')
    };
    const checkoutBtn = document.querySelector('[data-cart-checkout]');

    function render(items) {
      if (!items.length) {
        listEl.innerHTML = `<div class="cart-empty"><div class="glyph">✦</div><h3>Your selection is empty</h3><p class="lede center">Discover the collection and start curating your edit.</p><a class="btn btn-primary" href="products.html">Browse the Collection</a></div>`;
      } else {
        listEl.innerHTML = items.map(line => `
          <div class="cart-item" data-key="${escapeAttr(line.key)}">
            <div class="cart-item-media" aria-hidden="true">${escapeHtml(line.glyph || '✦')}</div>
            <div class="cart-item-info">
              <h3><a href="product-detail.html?slug=${encodeURIComponent(line.slug)}">${escapeHtml(line.name)}</a></h3>
              <p class="cart-item-meta">${[line.color, line.length].filter(Boolean).join(' · ') || 'Standard'} · ${KinvaraAPI.formatPrice(line.price)} each</p>
              <div class="cart-item-controls">
                <div class="qty-stepper">
                  <button type="button" data-dec aria-label="Decrease quantity">−</button>
                  <input type="number" min="1" max="99" value="${line.qty}" data-qty aria-label="Quantity">
                  <button type="button" data-inc aria-label="Increase quantity">+</button>
                </div>
                <button class="cart-item-remove" data-remove>Remove</button>
              </div>
            </div>
            <div class="cart-item-total"><span class="price">${KinvaraAPI.formatPrice(line.price * line.qty)}</span></div>
          </div>`).join('');

        listEl.querySelectorAll('.cart-item').forEach(row => {
          const key = row.getAttribute('data-key');
          const input = row.querySelector('[data-qty]');
          row.querySelector('[data-dec]').addEventListener('click', () => Cart.updateQty(key, parseInt(input.value, 10) - 1));
          row.querySelector('[data-inc]').addEventListener('click', () => Cart.updateQty(key, parseInt(input.value, 10) + 1));
          input.addEventListener('change', () => Cart.updateQty(key, parseInt(input.value, 10) || 1));
          row.querySelector('[data-remove]').addEventListener('click', () => {
            Cart.remove(key);
            Toast.show('Item removed from your selection', '✦');
          });
        });
      }

      const subtotal = Cart.subtotal();
      const shipping = items.length === 0 ? 0 : (subtotal >= 1200 ? 0 : 45);
      if (summaryEls.subtotal) summaryEls.subtotal.textContent = KinvaraAPI.formatPrice(subtotal);
      if (summaryEls.shipping) summaryEls.shipping.textContent = shipping === 0 ? 'Complimentary' : KinvaraAPI.formatPrice(shipping);
      if (summaryEls.total) summaryEls.total.textContent = KinvaraAPI.formatPrice(subtotal + shipping);
      if (summaryEls.count) summaryEls.count.textContent = String(items.reduce((s, i) => s + i.qty, 0));
      if (checkoutBtn) checkoutBtn.toggleAttribute('disabled', items.length === 0);
    }

    Cart.subscribe(render);

    const promoForm = document.querySelector('[data-promo-form]');
    if (promoForm) promoForm.addEventListener('submit', (e) => {
      e.preventDefault();
      Toast.show('Promo codes are validated securely at checkout', 'ℹ');
    });
  }

  /* ======================================================================
   * Page: Checkout
   * ==================================================================== */
  function pageCheckout() {
    const root = document.querySelector('[data-checkout]');
    if (!root) return;

    const summaryList = root.querySelector('[data-checkout-summary]');
    const summaryTotals = {
      subtotal: root.querySelector('[data-co-subtotal]'),
      shipping: root.querySelector('[data-co-shipping]'),
      total: root.querySelector('[data-co-total]')
    };
    const shippingRadios = root.querySelectorAll('input[name="shipping-method"]');
    const placeOrderBtn = root.querySelector('[data-place-order]');
    const successPanel = root.querySelector('[data-order-success]');
    const formPanel = root.querySelector('[data-checkout-form]');

    function shippingCost() {
      const selected = root.querySelector('input[name="shipping-method"]:checked');
      if (!selected) return 0;
      return selected.value === 'express' ? 75 : (Cart.subtotal() >= 1200 ? 0 : 45);
    }

    function renderSummary() {
      const items = Cart.getItems();
      if (summaryList) {
        summaryList.innerHTML = items.length
          ? items.map(line => `
            <div class="cart-item" style="grid-template-columns: 64px 1fr auto; padding: var(--space-sm)">
              <div class="cart-item-media" style="width:64px;height:64px;font-size:1.05rem" aria-hidden="true">${escapeHtml(line.glyph || '✦')}</div>
              <div class="cart-item-info"><h3 style="font-size:0.92rem">${escapeHtml(line.name)}</h3><p class="cart-item-meta">Qty ${line.qty}</p></div>
              <div class="cart-item-total"><span class="price" style="font-size:1rem">${KinvaraAPI.formatPrice(line.price * line.qty)}</span></div>
            </div>`).join('')
          : '<p class="lede">Your selection is empty — add pieces from the collection before checking out.</p>';
      }
      const subtotal = Cart.subtotal();
      const shipping = items.length ? shippingCost() : 0;
      if (summaryTotals.subtotal) summaryTotals.subtotal.textContent = KinvaraAPI.formatPrice(subtotal);
      if (summaryTotals.shipping) summaryTotals.shipping.textContent = shipping === 0 ? 'Complimentary' : KinvaraAPI.formatPrice(shipping);
      if (summaryTotals.total) summaryTotals.total.textContent = KinvaraAPI.formatPrice(subtotal + shipping);
      if (placeOrderBtn) placeOrderBtn.toggleAttribute('disabled', items.length === 0);
    }

    Cart.subscribe(renderSummary);
    shippingRadios.forEach(r => r.addEventListener('change', renderSummary));

    // Payment method selection styling
    const methodCards = root.querySelectorAll('.method-card');
    methodCards.forEach(card => {
      const input = card.querySelector('input');
      const sync = () => card.classList.toggle('is-selected', input.checked);
      input.addEventListener('change', () => { methodCards.forEach(c => c.classList.remove('is-selected')); sync(); });
      sync();
    });

    // Step indicator (purely presentational — single-page flow)
    const steps = root.querySelectorAll('.checkout-step');
    const sections = root.querySelectorAll('[data-checkout-section]');
    function activateStep(index) {
      steps.forEach((s, i) => {
        s.classList.toggle('is-active', i === index);
        s.classList.toggle('is-done', i < index);
      });
      sections.forEach((s, i) => s.style.display = i === index ? '' : 'none');
    }
    let currentStep = 0;
    activateStep(0);
    root.querySelectorAll('[data-step-next]').forEach(btn => btn.addEventListener('click', () => {
      const form = sections[currentStep].querySelector('form') || sections[currentStep];
      if (form.reportValidity && !form.reportValidity()) return;
      currentStep = Math.min(steps.length - 1, currentStep + 1);
      activateStep(currentStep);
      root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    root.querySelectorAll('[data-step-back]').forEach(btn => btn.addEventListener('click', () => {
      currentStep = Math.max(0, currentStep - 1);
      activateStep(currentStep);
      root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));

    const orderForm = root.querySelector('[data-order-form]');
    if (orderForm) {
      orderForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!Cart.getItems().length) return;
        placeOrderBtn.disabled = true;
        placeOrderBtn.textContent = 'Processing…';
        const payload = {
          items: Cart.getItems(),
          subtotal: Cart.subtotal(),
          shipping: shippingCost(),
          paymentMethod: (root.querySelector('input[name="payment-method"]:checked') || {}).value || 'card'
        };
        const order = await KinvaraAPI.submitOrder(payload);
        formPanel.style.display = 'none';
        successPanel.style.display = '';
        successPanel.querySelector('[data-order-id]').textContent = order.id;
        successPanel.querySelector('[data-order-total]').textContent = KinvaraAPI.formatPrice(payload.subtotal + payload.shipping);
        Cart.clear();
        successPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    renderSummary();
  }

  /* ======================================================================
   * Page: Account
   * ==================================================================== */
  async function pageAccount() {
    const root = document.querySelector('[data-account]');
    if (!root) return;

    const navButtons = root.querySelectorAll('[data-account-nav]');
    const panels = root.querySelectorAll('[data-account-panel]');
    navButtons.forEach(btn => btn.addEventListener('click', () => {
      navButtons.forEach(b => b.classList.remove('is-active'));
      panels.forEach(p => p.classList.remove('is-active'));
      btn.classList.add('is-active');
      root.querySelector(`[data-account-panel="${btn.getAttribute('data-account-nav')}"]`).classList.add('is-active');
    }));

    const ordersList = root.querySelector('[data-account-orders]');
    if (ordersList) {
      const orders = await KinvaraAPI.getOrders();
      const statusMap = { processing: ['Processing', 'is-processing'], 'in-transit': ['In Transit', 'is-transit'], delivered: ['Delivered', 'is-delivered'], cancelled: ['Cancelled', 'is-cancelled'] };
      ordersList.innerHTML = orders.map(o => {
        const [label, cls] = statusMap[o.status];
        return `<div class="order-row">
          <div><strong>${escapeHtml(o.id)}</strong><div class="cart-item-meta">${escapeHtml(o.date)} · ${o.items.length} item${o.items.length === 1 ? '' : 's'}</div></div>
          <span class="status-pill ${cls}">${label}</span>
          <span class="price">${KinvaraAPI.formatPrice(o.total)}</span>
          <button class="btn btn-sm btn-ghost" data-order-toggle="${escapeAttr(o.id)}">Details</button>
        </div>
        <div class="account-order-detail" data-order-detail="${escapeAttr(o.id)}" style="display:none; padding: var(--space-sm) var(--space-md); border:1px solid var(--surface-border); border-top:none; border-radius: 0 0 var(--radius-md) var(--radius-md); margin: -8px 0 var(--space-2xs);">
          ${o.items.map(it => `<div class="cart-item-meta">${escapeHtml(it.name)} — ${KinvaraAPI.formatPrice(it.price)}</div>`).join('')}
        </div>`;
      }).join('');
      ordersList.querySelectorAll('[data-order-toggle]').forEach(btn => btn.addEventListener('click', () => {
        const detail = ordersList.querySelector(`[data-order-detail="${btn.getAttribute('data-order-toggle')}"]`);
        const open = detail.style.display !== 'none';
        detail.style.display = open ? 'none' : 'block';
        btn.textContent = open ? 'Details' : 'Hide';
      }));
    }

    const wishlistGrid = root.querySelector('[data-account-wishlist]');
    if (wishlistGrid) {
      async function renderWishlist() {
        const ids = Wishlist.all();
        if (!ids.length) {
          wishlistGrid.innerHTML = `<div class="cart-empty"><div class="glyph">♥</div><p>Save pieces you love to find them here.</p><a class="btn btn-sm" href="products.html">Browse the Collection</a></div>`;
          return;
        }
        const all = await KinvaraAPI.getProducts({});
        const matches = all.filter(p => ids.includes(p.id));
        wishlistGrid.innerHTML = `<div class="product-grid">${matches.map(p => productCardMarkup(p)).join('')}</div>`;
        wireProductGrid(wishlistGrid);
      }
      Wishlist.subscribe(renderWishlist);
    }

    const settingsForm = root.querySelector('[data-account-settings]');
    if (settingsForm) settingsForm.addEventListener('submit', (e) => {
      e.preventDefault();
      Toast.show('Account details saved', '✓');
    });
  }

  /* ======================================================================
   * Accordion (FAQ / policies)
   * ==================================================================== */
  function initAccordions() {
    document.querySelectorAll('.accordion-item').forEach(item => {
      const trigger = item.querySelector('.accordion-trigger');
      const panel = item.querySelector('.accordion-panel');
      if (!trigger || !panel) return;
      trigger.addEventListener('click', () => {
        const expanded = trigger.getAttribute('aria-expanded') === 'true';
        trigger.setAttribute('aria-expanded', String(!expanded));
        panel.style.maxHeight = expanded ? '' : panel.scrollHeight + 'px';
      });
    });
  }

  /* ======================================================================
   * Newsletter forms (home / cta band)
   * ==================================================================== */
  function initNewsletterForms() {
    document.querySelectorAll('[data-newsletter-form]').forEach(form => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        Toast.show('Welcome to the KINVARA list — watch your inbox for early access', '✦');
        form.reset();
      });
    });
  }

  /* ======================================================================
   * Boot
   * ==================================================================== */
  function boot() {
    initLoader();
    initHeader();
    initCartChrome();
    initSmoothAnchors();
    initAccordions();
    initNewsletterForms();

    const page = document.body.getAttribute('data-page');
    switch (page) {
      case 'home': pageHome(); break;
      case 'products': pageProducts(); break;
      case 'product-detail': pageProductDetail(); break;
      case 'cart': pageCart(); break;
      case 'checkout': pageCheckout(); break;
      case 'account': pageAccount(); break;
      default: break;
    }
    initReveals();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // Expose minimal surface for debugging / cross-module use.
  window.Kinvara = { Cart, Wishlist, Toast };
})();
