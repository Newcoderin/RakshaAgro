// Backend API configuration: set to 'http://localhost:4000' or your deployed API URL.
// Leave empty ('') for static GitHub Pages mode with data/catalog.json fallback.
const API_BASE_URL = 'https://your-vercel-url.vercel.app';
let authToken = null;
let activeDealer = { shop_name: 'Kisan Seva Kendra' };

const FALLBACK_DATA = {
  stakeholders: {
    retailers: {
      title: 'Agro-Input Retailers & Local Dealers',
      badge: 'Zero Legal Risk • Higher Margins',
      pain: 'Fear of spurious batches ruining farmer trust, tight Kharif/Rabi working capital, and opaque distributor schemes.',
      solution: '100% batch & QR traceability, instant Form IX Principal Certificate generation, and 5–7% extra slab margins plus 2% UPI Cash Discount.',
      stats: ['₹800–₹1,500 extra profit / carton', 'Same-day digital Form IX PDF', '24–48 hr outbreak dispatch']
    }
  },
  catalog: [
    { id: 'CLR-185', name: 'Chlorantraniliprole 18.5% SC', category: 'Insecticides', margin: '12%', price: 9600, pack: '10 × 150 ml', pest: 'Bollworm, Stem Borer', cir: 'CIR-9(4)-2025-8841' },
    { id: 'NEM-150', name: 'Neem Oil (Azadirachtin 1500 ppm)', category: 'Bio-Pesticides & PGRs', margin: '28%', price: 4800, pack: '10 × 1 L', pest: 'Whitefly, Sucking Pests (Bio)', cir: 'CIR-9(3B)-2025-1102' }
  ],
  qrBatches: {
    'RA-CLR-2026-884': { valid: true, product: 'Chlorantraniliprole 18.5% SC', gtin: '8904123400884', mfg: 'Oct 2026', exp: 'Sep 2028', cir: 'CIR-9(4)-2025-8841', antidote: 'No specific antidote; treat symptomatically. Wash skin with soap & water.' }
  }
};

let STAKEHOLDERS = FALLBACK_DATA.stakeholders;
let CATALOG = FALLBACK_DATA.catalog;
let QR_BATCHES = FALLBACK_DATA.qrBatches;

let state = {
  lang: 'en',
  activeStakeholder: 'retailers',
  selectedCategory: 'All',
  searchQuery: '',
  cart: [{ id: 'CLR-185', qty: 1 }, { id: 'NEM-150', qty: 1 }],
  paymentMode: 'upi'
};
let toastTimer = null;

function showToast(msg) {
  const t = document.getElementById('toastBanner');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2400);
}

// Mobile Menu
document.getElementById('mobileMenuBtn').addEventListener('click', () => {
  document.getElementById('mobileMenu').classList.toggle('hidden');
});
document.querySelectorAll('.mob-link').forEach(a => {
  a.addEventListener('click', () => document.getElementById('mobileMenu').classList.add('hidden'));
});

// Language Toggle
document.getElementById('langToggleBtn').addEventListener('click', (e) => {
  state.lang = state.lang === 'en' ? 'hi' : 'en';
  e.currentTarget.textContent = state.lang === 'hi' ? 'हिं ✓' : 'EN / हिं';
  const h1 = document.getElementById('heroHeadline');
  const sub = document.getElementById('heroSubtext');
  const cta1 = document.getElementById('heroPrimaryCta');
  const cta2 = document.getElementById('heroSecondaryCta');
  if (state.lang === 'hi') {
    h1.innerHTML = 'असली सुरक्षा, <span class="italic text-shield">मंडी स्पीड</span> पर सीधी डिलीवरी।';
    sub.textContent = '100% CIB&RC प्रमाणित और QR-वेरिफाइड कीटनाशक व बायो-पेस्टीसाइड सीधे फॉर्म्युलेटर से मंगवाएं — तुरंत डिजिटल Form IX और 48 घंटे में डिलीवरी के साथ।';
    cta1.childNodes[0].textContent = 'होलसेल रेट देखें ';
    cta2.textContent = 'बैच QR वेरिफाई करें';
    showToast('भाषा हिंदी में बदली गई');
  } else {
    h1.innerHTML = 'Verified crop protection, delivered at <span class="italic text-shield">mandi speed.</span>';
    sub.textContent = 'Built for licensed agro-dealers and FPOs who refuse to compromise on authenticity or margins. Source CIB&RC-audited synthetics and biologicals direct from formulators—with same-day Form IX and 48-hour regional dispatch.';
    cta1.childNodes[0].textContent = 'Explore Wholesale Rates ';
    cta2.textContent = 'Verify Batch QR';
    showToast('Language set to English');
  }
});

// Stakeholder Switcher
function renderStakeholder() {
  const data = STAKEHOLDERS[state.activeStakeholder] || STAKEHOLDERS.retailers;
  document.querySelectorAll('.stakeholder-tab').forEach(btn => {
    const active = btn.dataset.stakeholder === state.activeStakeholder;
    btn.className = active
      ? 'stakeholder-tab px-4 py-2 rounded-lg text-xs font-semibold bg-white text-ink shadow-sm transition cursor-pointer'
      : 'stakeholder-tab px-4 py-2 rounded-lg text-xs font-semibold text-muted hover:text-ink transition cursor-pointer';
  });
  document.getElementById('stakeholderCard').innerHTML = `
    <div class="lg:col-span-7 space-y-5">
      <div class="font-mono text-[11px] uppercase tracking-widest text-amberx font-semibold">${data.badge}</div>
      <h3 class="font-serif text-2xl sm:text-3xl font-semibold text-ink">${data.title}</h3>
      <div class="grid sm:grid-cols-2 gap-5 pt-2">
        <div class="border-l-2 border-rose-400 pl-4">
          <div class="font-mono text-[10px] uppercase tracking-wider text-rose-700 font-semibold mb-1">Industry Pain Point</div>
          <p class="text-sm text-muted leading-relaxed">${data.pain}</p>
        </div>
        <div class="border-l-2 border-shield pl-4">
          <div class="font-mono text-[10px] uppercase tracking-wider text-shield font-semibold mb-1">RakshaAgro Advantage</div>
          <p class="text-sm text-ink leading-relaxed">${data.solution}</p>
        </div>
      </div>
    </div>
    <div class="lg:col-span-5 bg-white border hairline rounded-xl p-5 space-y-3">
      <div class="font-mono text-[10px] uppercase tracking-widest text-muted pb-2 border-b hairline">Verified Commercial Outcomes</div>
      ${data.stats.map((s, idx) => `
        <div class="flex items-center justify-between py-2 border-b hairline last:border-b-0 text-sm">
          <span class="font-semibold text-ink">${s}</span>
          <span class="font-mono text-xs text-shield">0${idx + 1}</span>
        </div>
      `).join('')}
    </div>
  `;
}

document.querySelectorAll('.stakeholder-tab').forEach(btn => {
  btn.addEventListener('click', () => { state.activeStakeholder = btn.dataset.stakeholder; renderStakeholder(); });
});

// Catalog
function renderCatalog() {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = CATALOG.filter(item => {
    const matchCat = state.selectedCategory === 'All' || item.category === state.selectedCategory;
    const matchSearch = !q || item.name.toLowerCase().includes(q) || item.pest.toLowerCase().includes(q) || item.cir.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });
  const grid = document.getElementById('catalogGrid');
  if (filtered.length === 0) {
    grid.innerHTML = `<div class="col-span-full bg-white rounded-xl border hairline text-center py-12 text-sm text-muted">No matching molecules found.</div>`;
    return;
  }
  grid.innerHTML = filtered.map(item => {
    const isLiquid = item.pack.includes('ml') || item.pack.includes('L');
    const packIcon = isLiquid
      ? '<svg class="w-4 h-4 text-shield shrink-0" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 3h6m-5 0v3l-3 4.5V19a2 2 0 002 2h6a2 2 0 002-2v-8.5L14 6V3"/></svg>'
      : '<svg class="w-4 h-4 text-amberx shrink-0" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 7l2-3h10l2 3v12a2 2 0 01-2 2H7a2 2 0 01-2-2V7zm4 4h6"/></svg>';
    return `
      <div class="bg-white rounded-xl border hairline p-5 flex flex-col justify-between hover:border-shield/50 transition">
        <div>
          <div class="flex items-center justify-between gap-2 mb-3">
            <span class="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider ${item.category.includes('Bio') ? 'text-shield font-semibold' : 'text-muted'}">${packIcon}${item.category}</span>
            <span class="px-2 py-0.5 rounded bg-amber-50 text-amberx font-mono text-[11px] font-semibold">${item.margin} Margin</span>
          </div>
          <h3 class="font-bold text-ink text-[15px] leading-snug">${item.name}</h3>
          <p class="text-xs text-muted mt-1">${item.pest}</p>
          <div class="mt-3 pt-2.5 border-t hairline flex items-center justify-between text-[11px] font-mono text-muted">
            <span>${item.pack}</span>
            <span>${item.cir}</span>
          </div>
        </div>
        <div class="mt-4 pt-3 border-t hairline flex items-center justify-between gap-3">
          <div>
            <div class="text-[10px] font-mono uppercase text-muted">Case Rate</div>
            <div class="font-mono text-lg font-bold text-ink tabular-nums">₹${item.price.toLocaleString('en-IN')}</div>
          </div>
          <button type="button" data-add-id="${item.id}" class="add-to-cart-btn px-3.5 py-2 rounded-lg bg-ink hover:bg-shield text-white text-xs font-semibold transition cursor-pointer">
            + Add Carton
          </button>
        </div>
      </div>`;
  }).join('');

  document.querySelectorAll('.add-to-cart-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.addId;
      const existing = state.cart.find(c => c.id === id);
      if (existing) existing.qty += 1;
      else state.cart.push({ id, qty: 1 });
      renderCart();
      showToast('Added carton to Order Sheet');
    });
  });
}

document.querySelectorAll('.cat-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.selectedCategory = btn.dataset.cat;
    document.querySelectorAll('.cat-btn').forEach(b => {
      const active = b.dataset.cat === state.selectedCategory;
      b.className = active
        ? 'cat-btn px-3.5 py-2 rounded-lg text-xs font-semibold bg-ink text-white transition cursor-pointer'
        : 'cat-btn px-3.5 py-2 rounded-lg text-xs font-semibold bg-white border hairline text-muted hover:text-ink transition cursor-pointer';
    });
    renderCatalog();
  });
});

document.getElementById('catalogSearch').addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  renderCatalog();
});

// Cart Drawer
function renderCart() {
  const totalItems = state.cart.reduce((s, c) => s + c.qty, 0);
  document.getElementById('cartCountBadge').textContent = totalItems;

  let bioCount = 0, chemCount = 0, subtotal = 0;
  state.cart.forEach(c => {
    const prod = CATALOG.find(p => p.id === c.id);
    if (!prod) return;
    subtotal += prod.price * c.qty;
    if (prod.category.includes('Bio')) bioCount += c.qty;
    else chemCount += c.qty;
  });

  const bundleMet = bioCount >= 1 && chemCount >= 1;
  document.getElementById('bundleStatusPill').innerHTML = bundleMet
    ? `<span class="text-shield font-semibold">✓ 1:3 Bio-Bundle Active</span> (${bioCount} Bio + ${chemCount} Chem)`
    : `<span class="text-amberx font-semibold">Bundle Tip:</span> Pair 1 Bio + 3 Chem SKUs`;

  const pct = Math.min(100, Math.round((subtotal / 15000) * 100));
  document.getElementById('deliveryProgressBar').style.width = `${pct}%`;
  document.getElementById('deliveryProgressPct').textContent = `${pct}%`;
  document.getElementById('deliveryProgressLabel').textContent = subtotal >= 15000
    ? '✓ Free 48h delivery unlocked'
    : `Add ₹${(15000 - subtotal).toLocaleString('en-IN')} for free delivery`;

  const container = document.getElementById('cartItemsContainer');
  if (state.cart.length === 0) {
    container.innerHTML = `<div class="text-center py-12 text-xs text-muted">Order sheet is empty. Add cartons from the rate card.</div>`;
  } else {
    container.innerHTML = state.cart.map(c => {
      const prod = CATALOG.find(p => p.id === c.id);
      if (!prod) return '';
      return `
        <div class="p-3.5 rounded-xl border hairline bg-canvas flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="font-bold text-xs text-ink truncate">${prod.name}</div>
            <div class="font-mono text-[11px] text-muted">${prod.pack} • ₹${prod.price.toLocaleString('en-IN')}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" data-qty-id="${prod.id}" data-delta="-1" class="qty-btn w-7 h-7 rounded border hairline bg-white font-mono text-xs font-bold cursor-pointer">−</button>
            <span class="font-mono text-xs font-bold w-5 text-center">${c.qty}</span>
            <button type="button" data-qty-id="${prod.id}" data-delta="1" class="qty-btn w-7 h-7 rounded border hairline bg-white font-mono text-xs font-bold cursor-pointer">+</button>
          </div>
        </div>
      `;
    }).join('');
    document.querySelectorAll('.qty-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.qtyId;
        const delta = Number(btn.dataset.delta);
        const item = state.cart.find(c => c.id === id);
        if (!item) return;
        item.qty += delta;
        if (item.qty <= 0) state.cart = state.cart.filter(c => c.id !== id);
        renderCart();
      });
    });
  }

  const cdDiscount = state.paymentMode === 'upi' ? Math.round(subtotal * 0.02) : 0;
  const netPayable = subtotal - cdDiscount;
  document.getElementById('cartSummary').innerHTML = `
    <div class="flex justify-between text-muted"><span>Gross Order Value</span><span class="font-mono">₹${subtotal.toLocaleString('en-IN')}</span></div>
    <div class="flex justify-between text-shield font-semibold"><span>2% UPI/RTGS Cash Discount</span><span class="font-mono">−₹${cdDiscount.toLocaleString('en-IN')}</span></div>
    <div class="flex justify-between text-base font-bold text-ink pt-2 border-t hairline"><span>Net Payable</span><span class="font-mono">₹${netPayable.toLocaleString('en-IN')}</span></div>
  `;
  document.getElementById('checkoutBtn').disabled = state.cart.length === 0;
  document.getElementById('copyWhatsappBtn').disabled = state.cart.length === 0;

  const mobBar = document.getElementById('mobileOrderBar');
  if (totalItems > 0) {
    mobBar.classList.remove('hidden');
    document.getElementById('mobOrderMeta').textContent = `${totalItems} carton${totalItems > 1 ? 's' : ''} • ${state.paymentMode === 'upi' ? 'UPI 2% CD' : 'NBFC BNPL'}`;
    document.getElementById('mobOrderTotal').textContent = `₹${netPayable.toLocaleString('en-IN')}`;
  } else {
    mobBar.classList.add('hidden');
  }
}

document.getElementById('openCartBtn').addEventListener('click', () => document.getElementById('cartDrawerBackdrop').classList.remove('hidden'));
document.getElementById('mobOpenCartBtn').addEventListener('click', () => document.getElementById('cartDrawerBackdrop').classList.remove('hidden'));
document.getElementById('closeCartBtn').addEventListener('click', () => document.getElementById('cartDrawerBackdrop').classList.add('hidden'));

document.querySelectorAll('.pay-mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.paymentMode = btn.dataset.pay;
    document.querySelectorAll('.pay-mode-btn').forEach(b => {
      const active = b.dataset.pay === state.paymentMode;
      b.className = active
        ? 'pay-mode-btn py-2 px-3 rounded-lg text-xs font-semibold bg-shield text-white border border-shield cursor-pointer'
        : 'pay-mode-btn py-2 px-3 rounded-lg text-xs font-semibold bg-white text-ink border hairline cursor-pointer';
    });
    renderCart();
  });
});

document.getElementById('copyWhatsappBtn').addEventListener('click', () => {
  const lines = state.cart.map(c => {
    const p = CATALOG.find(x => x.id === c.id);
    return p ? `• ${p.name} x ${c.qty} case(s) (₹${(p.price * c.qty).toLocaleString('en-IN')})` : '';
  }).filter(Boolean).join('\n');
  const text = `*RakshaAgro Wholesale Order*\n${lines}\nSettlement: ${state.paymentMode === 'upi' ? 'UPI/RTGS (2% CD)' : 'Agri-NBFC 21-Day BNPL'}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast('WhatsApp order copied!')).catch(() => showToast('Order ready to paste'));
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    showToast('WhatsApp order copied!');
  }
});


// Phone OTP Auth Modal
document.getElementById('openAuthModalBtn').addEventListener('click', () => document.getElementById('authModal').classList.remove('hidden'));
document.getElementById('closeAuthModalBtn').addEventListener('click', () => document.getElementById('authModal').classList.add('hidden'));

document.getElementById('sendOtpBtn').addEventListener('click', async () => {
  const phone = document.getElementById('authPhone').value.trim();
  if (!phone) return showToast('Enter a valid phone number');
  if (API_BASE_URL) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone })
      });
      const json = await res.json();
      if (!res.ok) return showToast(json.error || 'Failed to send OTP');
    } catch (e) {
      return showToast('API unreachable');
    }
  }
  document.getElementById('otpStepBox').classList.remove('hidden');
  document.getElementById('sendOtpBtn').classList.add('hidden');
  document.getElementById('verifyOtpBtn').classList.remove('hidden');
  showToast(API_BASE_URL ? 'OTP sent to your mobile' : 'Demo mode: enter any 6 digits');
});

document.getElementById('verifyOtpBtn').addEventListener('click', async () => {
  const phone = document.getElementById('authPhone').value.trim();
  const token = document.getElementById('authOtpCode').value.trim();
  if (API_BASE_URL) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, token })
      });
      const json = await res.json();
      if (!res.ok) return showToast(json.error || 'Invalid OTP');
      authToken = json.access_token;
      activeDealer = json.dealer || { shop_name: phone };
    } catch (e) {
      return showToast('Verification failed');
    }
  } else {
    authToken = 'demo-token';
  }
  document.getElementById('openAuthModalBtn').textContent = `✓ ${activeDealer.shop_name}`;
  document.getElementById('authModal').classList.add('hidden');
  showToast('Signed in successfully');
});

// Checkout (Live API when API_BASE_URL is configured, otherwise local demo)
document.getElementById('checkoutBtn').addEventListener('click', async () => {
  let msg = 'Your Form IX Principal Certificate & GST invoice will be dispatched via WhatsApp within 15 minutes, with 48-hour hub delivery scheduled.';
  if (API_BASE_URL) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) },
        body: JSON.stringify({
          payment_mode: state.paymentMode === 'upi' ? 'upi_rtgs' : 'nbfc_bnpl',
          items: state.cart.map(c => ({ product_id: c.id, qty_cases: c.qty }))
        })
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || 'Order validation failed');
        return;
      }
      msg = `Order #${json.order.id.slice(0, 8).toUpperCase()} confirmed for ₹${Number(json.order.net_payable_inr).toLocaleString('en-IN')}. Form IX & GST invoice queued for WhatsApp.`;
    } catch (err) {
      showToast('API unreachable — showing local confirmation');
    }
  }
  document.getElementById('cartDrawerBackdrop').classList.add('hidden');
  document.getElementById('orderModalMsg').textContent = msg;
  document.getElementById('orderModal').classList.remove('hidden');
  state.cart = [];
  renderCart();
});
document.getElementById('closeOrderModalBtn').addEventListener('click', () => document.getElementById('orderModal').classList.add('hidden'));

// QR Verifier (Live API when API_BASE_URL is configured, otherwise local fallback)
async function renderQrResult(code) {
  const clean = code.trim().toUpperCase();
  const box = document.getElementById('qrResultBox');
  let record = QR_BATCHES[clean] || null;

  if (API_BASE_URL && clean) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/verify/${encodeURIComponent(clean)}`);
      if (res.ok) {
        const json = await res.json();
        const b = json.batch;
        record = {
          valid: true,
          product: b.products?.name || 'Verified Formulation',
          cir: b.products?.cibrc_cir_no || 'CIB&RC Active',
          gtin: b.gtin,
          mfg: b.mfg_date,
          exp: b.exp_date,
          antidote: b.antidote_instructions
        };
      } else {
        record = null;
      }
    } catch (err) {
      // Fallback to local QR_BATCHES
    }
  }

  if (!record) {
    box.innerHTML = `
      <div class="flex items-center justify-between border-b border-rose-200 pb-3 mb-3">
        <span class="font-mono text-xs font-semibold text-rose-700">INSPECTION FAILED</span>
        <span class="px-2 py-0.5 rounded bg-rose-600 text-white font-mono text-[11px] font-semibold">SPURIOUS ALERT</span>
      </div>
      <div class="font-bold text-base text-rose-900 mb-1">Unregistered Batch: ${clean || 'EMPTY'}</div>
      <p class="text-xs text-muted leading-relaxed">Not found in RakshaAgro's CIB&amp;RC audited ledger. Do not stock or bill this pack.</p>
    `;
    return;
  }
  box.innerHTML = `
    <div class="flex items-center justify-between border-b hairline pb-3.5 mb-4">
      <div class="flex items-center gap-3">
        <svg class="w-10 h-10 text-ink bg-canvas p-1 rounded-lg border hairline" viewBox="0 0 24 24" fill="currentColor"><path d="M3 3h8v8H3V3zm2 2v4h4V5H5zm8-2h8v8h-8V3zm2 2v4h4V5h-4zM3 13h8v8H3v-8zm2 2v4h4v-4H5zm13-2h3v2h-3v-2zm-5 0h3v3h-3v-3zm5 4h3v4h-3v-4zm-5 2h3v2h-3v-2z"/></svg>
        <div>
          <div class="font-mono text-xs font-semibold text-shield">✓ 100% QR VERIFIED</div>
          <div class="font-mono text-xs text-muted">${clean}</div>
        </div>
      </div>
      <span class="px-2.5 py-1 rounded bg-emerald-50 text-shield font-mono text-[11px] font-semibold">ZERO-NAKLI</span>
    </div>
    <div class="grid grid-cols-2 gap-3.5 text-xs">
      <div><span class="text-muted block">Molecule</span><span class="font-bold text-ink">${record.product}</span></div>
      <div><span class="text-muted block">CIB&amp;RC CIR</span><span class="font-mono font-semibold text-shield">${record.cir}</span></div>
      <div><span class="text-muted block">GTIN</span><span class="font-mono font-semibold text-ink">${record.gtin}</span></div>
      <div><span class="text-muted block">Mfg → Exp</span><span class="font-mono font-semibold text-ink">${record.mfg} → ${record.exp}</span></div>
    </div>
    <div class="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
      <strong>Antidote &amp; Safety:</strong> ${record.antidote}
    </div>
  `;
}

document.getElementById('verifyQrBtn').addEventListener('click', () => renderQrResult(document.getElementById('qrInput').value));
document.querySelectorAll('.sample-qr').forEach(btn => {
  btn.addEventListener('click', () => { document.getElementById('qrInput').value = btn.dataset.code; renderQrResult(btn.dataset.code); });
});

// Form IX Preview & PDF Download
function renderFormIX() {
  const shop = document.getElementById('kycShop').value.trim() || 'Kisan Seva Kendra';
  const dist = document.getElementById('kycDistrict').value;
  const lic = document.getElementById('kycLicense').value.trim() || 'HR/KNL/PEST/2025/0418';
  const gst = document.getElementById('kycGst').value.trim() || '06AABCK1234F1Z5';
  document.getElementById('formIXPreview').innerHTML = `
    <div class="flex items-start justify-between border-b-2 border-ink pb-4 mb-5">
      <div>
        <div class="font-mono text-[10px] uppercase tracking-wider text-muted">The Insecticides Rules, 1971 • Rule 10(4A)</div>
        <h3 class="font-serif text-xl font-semibold text-ink mt-0.5">FORM IX — Principal Certificate</h3>
      </div>
      <span class="px-2.5 py-1 rounded border border-shield text-shield font-mono text-[10px] font-semibold">ENDORSED</span>
    </div>
    <div class="space-y-3 text-xs">
      <div class="flex justify-between py-1.5 border-b hairline"><span class="text-muted">Authorized Dealer</span><span class="font-bold text-ink">${shop}</span></div>
      <div class="flex justify-between py-1.5 border-b hairline"><span class="text-muted">Permitted Territory</span><span class="font-bold text-ink">${dist}</span></div>
      <div class="flex justify-between py-1.5 border-b hairline"><span class="text-muted">Retail Form VIII No.</span><span class="font-mono font-semibold text-ink">${lic}</span></div>
      <div class="flex justify-between py-1.5 border-b hairline"><span class="text-muted">GSTIN (HSN 3808)</span><span class="font-mono font-semibold text-ink">${gst}</span></div>
      <div class="flex justify-between py-1.5"><span class="text-muted">Authorized SKUs</span><span class="font-semibold text-shield">12 Audited Synthetic &amp; Bio SKUs</span></div>
    </div>
  `;
}

document.getElementById('kycForm').addEventListener('submit', (e) => { e.preventDefault(); renderFormIX(); showToast('Form IX certificate updated'); });

document.getElementById('printFormIxBtn').addEventListener('click', async () => {
  if (API_BASE_URL) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/kyc/form-ix`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shop_name: document.getElementById('kycShop').value.trim(),
          district: document.getElementById('kycDistrict').value,
          form_viii_retail_no: document.getElementById('kycLicense').value.trim(),
          gstin: document.getElementById('kycGst').value.trim()
        })
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'RakshaAgro_FormIX.pdf';
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
    } catch (err) {}
  }
  window.print();
});

// Charts
function initCharts() {
  if (typeof Chart === 'undefined') return;
  new Chart(document.getElementById('mixChart'), {
    type: 'bar',
    data: {
      labels: ['Insecticides', 'Herbicides', 'Fungicides', 'Bio & PGRs'],
      datasets: [
        { label: 'Portfolio Share (%)', data: [40, 25, 20, 15], backgroundColor: '#141B1F', borderRadius: 6 },
        { label: 'Midpoint Margin (%)', data: [11, 13, 15, 28.5], backgroundColor: '#14452F', borderRadius: 6 }
      ]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } }, scales: { y: { beginAtZero: true } } }
  });
  new Chart(document.getElementById('marginChart'), {
    type: 'bar',
    data: {
      labels: ['Traditional 3-Tier', 'RakshaAgro Direct'],
      datasets: [{ label: 'Dealer Profit / ₹28k Order (₹)', data: [1950, 3500], backgroundColor: ['#94A3B8', '#D97706'], borderRadius: 6 }]
    },
    options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true } } }
  });
}

// Bootstrap App (loads live API if configured, else data/catalog.json, else inline fallback)
async function initApp() {
  try {
    const res = await fetch('data/catalog.json');
    if (res.ok) {
      const data = await res.json();
      STAKEHOLDERS = data.stakeholders || STAKEHOLDERS;
      CATALOG = data.catalog || CATALOG;
      QR_BATCHES = data.qrBatches || QR_BATCHES;
    }
  } catch (err) {}

  if (API_BASE_URL) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/catalog`);
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.catalog) && json.catalog.length > 0) {
          CATALOG = json.catalog.map(p => ({
            id: p.id,
            name: p.name,
            category: p.category,
            margin: `${p.dealer_margin_pct}%`,
            price: Number(p.wholesale_price_inr),
            pack: p.pack_size,
            pest: p.target_pests,
            cir: p.cibrc_cir_no
          }));
        }
      }
    } catch (err) {}
  }

  renderStakeholder();
  renderCatalog();
  renderCart();
  renderQrResult('RA-CLR-2026-884');
  renderFormIX();
  initCharts();
}

initApp();
