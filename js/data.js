/**
 * KINVARA — Data Layer
 * --------------------------------------------------------------------------
 * Mirrors the Laravel API surface described in the project brief so the
 * front end can be wired up to the real backend by swapping the
 * implementation of `KinvaraAPI` methods for `fetch()` calls against:
 *
 *   GET  /api/products            (filters: category, q, sort, min, max)
 *   GET  /api/products/{id}
 *   POST /api/cart
 *   POST /api/orders
 *   POST /api/payments
 *   GET  /api/reviews?product={id}
 *
 * Until that integration lands, everything below is served from an
 * in-memory catalogue so the storefront is fully demoable offline.
 * -------------------------------------------------------------------------- */

(function (global) {
  'use strict';

  const CATEGORIES = [
    { slug: 'wigs', name: 'Wigs', tagline: 'Hand-tied lace fronts & full units', glow: 'rgba(212,175,55,0.28)' },
    { slug: 'extensions', name: 'Extensions', tagline: 'Clip-ins, tape-ins & weft bundles', glow: 'rgba(26,58,92,0.5)' },
    { slug: 'care', name: 'Care', tagline: 'Treatments engineered for textured hair', glow: 'rgba(143,214,168,0.18)' },
    { slug: 'accessories', name: 'Accessories', tagline: 'Tools, satin wraps & finishing pieces', glow: 'rgba(212,175,55,0.18)' },
    { slug: 'bundles', name: 'Bundles', tagline: 'Curated sets at a considered price', glow: 'rgba(26,58,92,0.4)' }
  ];

  const COLORWAYS = [
    { id: 'jet', name: 'Jet Black', hex: '#15120f' },
    { id: 'espresso', name: 'Espresso Brown', hex: '#3b2618' },
    { id: 'honey', name: 'Honey Balayage', hex: '#9a6a35' },
    { id: 'auburn', name: 'Burnished Auburn', hex: '#7a3420' },
    { id: 'platinum', name: 'Platinum Ash', hex: '#cfc9bd' }
  ];

  const TEXTURES = ['Silky Straight', 'Body Wave', 'Deep Curl', 'Kinky Coily', 'Loose Curl'];
  const LENGTHS = ['12"', '16"', '20"', '24"', '28"'];

  const NAME_PARTS = {
    wigs: ['Aurelia', 'Imani', 'Seraphina', 'Naledi', 'Odessa', 'Themis', 'Solene', 'Zuri'],
    extensions: ['Velvet Weft', 'Silk Tape', 'Clip Cascade', 'Halo Strand', 'Luxe Volume'],
    care: ['Renewal Elixir', 'Silk Serum', 'Botanical Mask', 'Restorative Oil', 'Shine Mist'],
    accessories: ['Satin Wrap', 'Wig Stand', 'Edge Brush', 'Detangling Comb', 'Travel Case'],
    bundles: ['Discovery Set', 'Signature Duo', 'Complete Ritual', 'Starter Edit', 'Atelier Trio']
  };

  const REVIEW_AUTHORS = ['Akosua B.', 'Efua T.', 'Naa A.', 'Abena K.', 'Adjoa M.', 'Yaa O.', 'Esi N.', 'Adwoa S.', 'Linda P.', 'Mariama D.'];
  const REVIEW_LINES = [
    'The lace melts beautifully and the density is exactly as described — worth every cedi.',
    'Arrived in stunning packaging, smells incredible and feels far more premium than the price suggests.',
    'I have re-ordered twice now. The texture holds up after multiple installs and washes.',
    'Customer care talked me through sizing over WhatsApp — genuinely thoughtful service.',
    'Took a star off only because I wish there were more colour options at this length.',
    'This replaced three products in my routine. My curls have never been this defined.',
    'Shipping to Kumasi was faster than expected and the unit needed almost no styling.',
    'Beautifully soft, minimal shedding after the first month of daily wear.',
    'The shine is natural, not glassy — exactly the editorial finish I was after.',
    'Worth saving up for. It still looks freshly install three weeks later.'
  ];

  let _idCounter = 1000;
  function nextId() { return (_idCounter++).toString(36); }

  function seededRandom(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function buildCatalogue() {
    const rand = seededRandom(20240601);
    const products = [];
    let sku = 4200;

    CATEGORIES.forEach((cat, ci) => {
      const names = NAME_PARTS[cat.slug];
      names.forEach((base, ni) => {
        const variantCount = cat.slug === 'wigs' || cat.slug === 'extensions' ? 2 : 1;
        for (let v = 0; v < variantCount; v++) {
          const id = nextId();
          const isHair = cat.slug === 'wigs' || cat.slug === 'extensions' || cat.slug === 'bundles';
          const texture = isHair ? TEXTURES[Math.floor(rand() * TEXTURES.length)] : null;
          const length = isHair ? LENGTHS[Math.floor(rand() * LENGTHS.length)] : null;
          const basePrice = Math.round((cat.slug === 'wigs' ? 1450 + rand() * 2200
            : cat.slug === 'extensions' ? 650 + rand() * 1400
            : cat.slug === 'bundles' ? 980 + rand() * 1600
            : cat.slug === 'care' ? 140 + rand() * 320
            : 90 + rand() * 260) / 10) * 10;
          const onSale = rand() > 0.74;
          const price = onSale ? Math.round(basePrice * 0.84 / 5) * 5 : basePrice;
          const rating = Math.round((3.6 + rand() * 1.35) * 10) / 10;
          const reviewCount = 6 + Math.floor(rand() * 140);
          const colorways = isHair
            ? shuffle(COLORWAYS, rand).slice(0, 2 + Math.floor(rand() * 3))
            : [];
          const name = isHair ? `${base} ${texture.split(' ')[0]} ${cat.name === 'Wigs' ? 'Lace Wig' : cat.name === 'Extensions' ? 'Extensions' : ''}`.trim()
            : `${base}`;

          products.push({
            id,
            sku: `KIN-${cat.slug.slice(0, 3).toUpperCase()}-${sku++}`,
            name,
            slug: slugify(`${name}-${id}`),
            category: cat.slug,
            categoryName: cat.name,
            price,
            compareAtPrice: onSale ? basePrice : null,
            onSale,
            isNew: rand() > 0.8,
            rating,
            reviewCount,
            texture,
            length,
            colorways,
            glyph: name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase(),
            mediaSeed: Math.floor(rand() * 100000),
            description: descriptionFor(cat.slug, base, texture, length),
            highlights: highlightsFor(cat.slug),
            careGuide: careGuideFor(cat.slug),
            stock: 4 + Math.floor(rand() * 60)
          });
        }
      });
    });

    return products;
  }

  function shuffle(arr, rand) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function slugify(str) {
    return str.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  }

  function descriptionFor(cat, base, texture, length) {
    switch (cat) {
      case 'wigs':
        return `${base} is hand-tied strand by strand onto a breathable HD lace base, finished in a ${texture ? texture.toLowerCase() : 'silky straight'} texture at ${length || '20"'}. Pre-plucked and bleached knots give an undetectable, scalp-true finish that moves exactly like natural hair — engineered for Accra's climate and styled to hold for months with proper care.`;
      case 'extensions':
        return `${base} is cut from double-drawn, ethically sourced bundles for maximum fullness from root to tip. Designed for quick application and all-day wear, it blends seamlessly with textures from loose wave to coily, adding instant length and density without weight.`;
      case 'care':
        return `${base} is formulated with shea, baobab and marula actives to nourish textured and chemically treated hair. Free from sulphates and parabens, it restores moisture balance, seals the cuticle for lasting shine, and is gentle enough for weekly use on both natural hair and extensions.`;
      case 'accessories':
        return `${base} is the finishing detail your routine has been missing — considered materials, refined silhouette, and a function-first design that protects your investment in your hair while looking beautiful on your vanity.`;
      case 'bundles':
      default:
        return `${base} brings together our most-loved pieces in one considered edit, curated to take you from install to maintenance with nothing left to guess. A thoughtful introduction to the KINVARA ritual, beautifully packaged and ready to gift.`;
    }
  }

  function highlightsFor(cat) {
    const common = ['Ethically sourced & cruelty-free', 'Crafted for textured hair & melanin-rich skin tones'];
    switch (cat) {
      case 'wigs':
        return ['100% Remy human hair', 'HD breathable lace front', 'Pre-plucked hairline & baby hairs', ...common];
      case 'extensions':
        return ['Double-drawn for density', 'Heat-safe up to 180°C', 'Reusable for 12+ months with care', ...common];
      case 'care':
        return ['Sulphate & paraben free', 'Enriched with shea, baobab & marula', 'Suitable for daily or weekly use', ...common];
      case 'accessories':
        return ['Premium, durable materials', 'Travel-friendly design', 'Protects your hair investment', ...common];
      case 'bundles':
      default:
        return ['Curated multi-piece set', 'Beautifully gift-ready packaging', 'Considered value vs. buying separately', ...common];
    }
  }

  function careGuideFor(cat) {
    switch (cat) {
      case 'wigs':
        return [
          { title: 'Detangle gently', body: 'Start at the ends with a wide-tooth comb, working upward in small sections to prevent stress on the lace.' },
          { title: 'Wash with care', body: 'Use lukewarm water and a sulphate-free shampoo every 8–10 wears, always finishing with a nourishing conditioner.' },
          { title: 'Air dry on a stand', body: 'Let your unit dry naturally on a wig stand away from direct heat to preserve the curl pattern and lace integrity.' },
          { title: 'Store thoughtfully', body: 'Keep in a satin bag or on a stand in a cool, dry space — never folded or compressed.' }
        ];
      case 'extensions':
        return [
          { title: 'Section before applying', body: 'Clean partings give a seamless blend and protect your natural hair from tension.' },
          { title: 'Brush from the ends', body: 'Always detangle from the tips upward using a loop or boar-bristle brush.' },
          { title: 'Limit heat exposure', body: 'Use a heat-protectant and keep styling tools below 180°C to extend the life of the bundle.' },
          { title: 'Store on a hanger', body: 'Hang or coil loosely in their pouch to prevent matting between wears.' }
        ];
      case 'care':
        return [
          { title: 'Patch test first', body: 'Apply a small amount to your wrist 24 hours before first full use, especially on color-treated hair.' },
          { title: 'Apply to damp hair', body: 'Actives absorb best on clean, damp strands — focus mid-length to ends.' },
          { title: 'Be consistent', body: 'Visible results build over 4–6 weeks of regular use as part of your wash routine.' },
          { title: 'Seal it in', body: 'Follow with a light oil to lock in moisture, especially in drier harmattan months.' }
        ];
      default:
        return [
          { title: 'Read the included guide', body: 'Each piece ships with care notes specific to its materials and finish.' },
          { title: 'Clean gently', body: 'Wipe with a soft, slightly damp cloth — avoid harsh solvents or abrasive brushes.' },
          { title: 'Store properly', body: 'Keep in a cool, dry place away from direct sunlight to preserve colour and shape.' },
          { title: 'Handle with care', body: 'Treat each piece as an investment — small habits extend its life significantly.' }
        ];
    }
  }

  function buildReviews(products) {
    const rand = seededRandom(8675309);
    const byProduct = {};
    products.forEach((p) => {
      const count = 2 + Math.floor(rand() * 4);
      const list = [];
      for (let i = 0; i < count; i++) {
        const rating = Math.max(3, Math.min(5, Math.round(p.rating + (rand() - 0.5) * 1.6)));
        list.push({
          id: nextId(),
          productId: p.id,
          author: REVIEW_AUTHORS[Math.floor(rand() * REVIEW_AUTHORS.length)],
          rating,
          title: rating >= 5 ? 'Exceeded expectations' : rating === 4 ? 'Lovely quality' : 'Good, with small notes',
          body: REVIEW_LINES[Math.floor(rand() * REVIEW_LINES.length)],
          date: relativeDateLabel(Math.floor(rand() * 90) + 1),
          verified: rand() > 0.18
        });
      }
      byProduct[p.id] = list;
    });
    return byProduct;
  }

  function relativeDateLabel(daysAgo) {
    if (daysAgo < 7) return `${daysAgo} day${daysAgo === 1 ? '' : 's'} ago`;
    if (daysAgo < 60) return `${Math.floor(daysAgo / 7)} week${Math.floor(daysAgo / 7) === 1 ? '' : 's'} ago`;
    return `${Math.floor(daysAgo / 30)} month${Math.floor(daysAgo / 30) === 1 ? '' : 's'} ago`;
  }

  // Build once, memoise on the global namespace.
  const PRODUCTS = buildCatalogue();
  const REVIEWS = buildReviews(PRODUCTS);

  const TESTIMONIALS = [
    { quote: 'KINVARA redefined what I expect from a hair brand operating in Ghana — the unboxing alone feels like a luxury fashion delivery.', author: 'Nana A. — Accra', rating: 5 },
    { quote: 'The 3D preview on the product page sold me before the unit even arrived. It looked exactly as shown.', author: 'Esi B. — Kumasi', rating: 5 },
    { quote: 'Mobile Money checkout took less than a minute. Painless, fast, and the order tracking kept me in the loop.', author: 'Adjoa R. — Takoradi', rating: 4 },
    { quote: 'Three installs in and the lace still looks brand new. This is the quality I travelled abroad to find before.', author: 'Linda K. — Tema', rating: 5 }
  ];

  const ORDER_STATUSES = ['processing', 'in-transit', 'delivered', 'cancelled'];

  function buildSampleOrders() {
    const rand = seededRandom(424242);
    const orders = [];
    for (let i = 0; i < 6; i++) {
      const items = shuffle(PRODUCTS, rand).slice(0, 1 + Math.floor(rand() * 3));
      const total = items.reduce((sum, p) => sum + p.price, 0) + 45;
      orders.push({
        id: `KIN-${10342 + i}`,
        date: relativeDateLabel(3 + i * 11),
        status: ORDER_STATUSES[i % ORDER_STATUSES.length],
        items,
        total
      });
    }
    return orders;
  }

  const SAMPLE_ORDERS = buildSampleOrders();

  /* ---------------------------------------------------------------------
   * Public API — async to mirror real network calls (and ease the swap
   * to genuine `fetch()` requests against the Laravel backend later).
   * ------------------------------------------------------------------- */
  const KinvaraAPI = {
    CATEGORIES,
    COLORWAYS,

    async getProducts(filters = {}) {
      await tick();
      let results = PRODUCTS.slice();

      if (filters.category) {
        results = results.filter(p => p.category === filters.category);
      }
      if (filters.q) {
        const q = filters.q.trim().toLowerCase();
        results = results.filter(p =>
          p.name.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q) ||
          (p.texture && p.texture.toLowerCase().includes(q))
        );
      }
      if (filters.minPrice != null) results = results.filter(p => p.price >= filters.minPrice);
      if (filters.maxPrice != null) results = results.filter(p => p.price <= filters.maxPrice);
      if (filters.onSale) results = results.filter(p => p.onSale);

      switch (filters.sort) {
        case 'price-asc': results.sort((a, b) => a.price - b.price); break;
        case 'price-desc': results.sort((a, b) => b.price - a.price); break;
        case 'rating': results.sort((a, b) => b.rating - a.rating); break;
        case 'newest': results.sort((a, b) => (b.isNew === a.isNew) ? 0 : b.isNew ? 1 : -1); break;
        default: break; // 'featured'
      }

      return results;
    },

    async getProduct(idOrSlug) {
      await tick();
      return PRODUCTS.find(p => p.id === idOrSlug || p.slug === idOrSlug) || null;
    },

    async getRelated(product, limit = 4) {
      await tick();
      return PRODUCTS.filter(p => p.category === product.category && p.id !== product.id).slice(0, limit);
    },

    async getReviews(productId) {
      await tick();
      return REVIEWS[productId] || [];
    },

    async getTestimonials() {
      await tick();
      return TESTIMONIALS;
    },

    async getOrders() {
      await tick();
      return SAMPLE_ORDERS;
    },

    async submitOrder(payload) {
      await tick(360);
      return { id: `KIN-${10000 + Math.floor(Math.random() * 9000)}`, status: 'processing', ...payload };
    },

    formatPrice(amount) {
      return `GH₵ ${Number(amount).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    },

    starString(rating) {
      const full = Math.round(rating);
      return '★★★★★☆☆☆☆☆'.slice(5 - full, 10 - full);
    }
  };

  function tick(ms) {
    return new Promise(resolve => setTimeout(resolve, ms != null ? ms : 90 + Math.random() * 120));
  }

  global.KinvaraAPI = KinvaraAPI;
})(window);
