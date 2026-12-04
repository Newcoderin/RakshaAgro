// Backend API configuration: set to 'http://localhost:4000' or your deployed API URL.
// Leave empty ('') for static GitHub Pages mode with data/catalog.json fallback.
const API_BASE_URL = window.location.hostname === 'localhost' ? 'http://localhost:4000' : (window.location.hostname.endsWith('.vercel.app') ? window.location.origin : '');
let authToken = null;
let activeDealer = null;
let activeProfile = null;
let isPlacingOrder = false;
let pendingIdempotencyKey = null;

const FREE_DELIVERY_THRESHOLD_PAISE = 15000 * 100;
const UPI_RTGS_DISCOUNT_BPS = 200; // 2.00%

const CATEGORY_MARGIN_RANGES = {
  Insecticides: '8–14%',
  Fungicides: '12–18%',
  Herbicides: '10–16%',
  'Bio-Pesticides & PGRs': '22–35%',
};

const VALID_GSTIN_STATE_CODES = new Set([
  '01','02','03','04','05','06','07','08','09','10',
  '11','12','13','14','15','16','17','18','19','20',
  '21','22','23','24','27','29','30','31','32','33',
  '34','35','36','37','38'
]);

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const LICENSE_PATTERN = /^[A-Z0-9\/\-]{5,32}$/;
const BATCH_CODE_PATTERN = /^[A-Z0-9\-]{3,40}$/;


// Escape untrusted text before interpolating it into HTML templates.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

const I18N = {
  en: {
    langToggledToast: 'Language set to English',
    heroHeadline: 'Crop protection procurement, <span class="italic text-shield">made clearer.</span>',
    heroSubtext: 'A procurement workspace for licensed agro-dealers and FPOs. Discover crop-protection products, review available batch information and manage wholesale orders through one streamlined platform.',
    heroPrimaryCta: 'Explore Wholesale Rates',
    heroSecondaryCta: 'Check Batch Record',
    addedCartonToast: 'Added carton to Order Sheet',
    freeDeliveryUnlocked: '✓ Trial order: free 48-hour doorstep delivery at ₹15,000+',
    addMoreForFreeDelivery: (amt) => `Add ${amt} more for free delivery`,
    orderSheetEmpty: 'Order sheet is empty. Add cartons from the rate card.',
    grossOrderValue: 'Gross Order Value',
    upiCashDiscount: '2% UPI/RTGS Cash Discount',
    netPayable: 'Net Payable',
    confirmOrderBtn: 'Confirm Wholesale Order',
    placingOrderBtn: 'Submitting Order...',
    authRequiredMsg: 'Sign in via Dealer Login (Phone OTP) before confirming an order.',
    emptyCartMsg: 'Your order sheet is empty. Add at least one carton first.',
    duplicateOrderBlocked: 'Order submission is already in progress.',
    orderConfirmedMsg: (id) => `Order submitted and awaiting payment (${id}).`,
    qrInvalidFormat: 'Enter a valid batch code (3–40 letters, numbers, or hyphens).',
    qrFakeTitle: 'NO MATCHING BATCH RECORD',
    qrFakeDesc: 'This demonstration code has no matching record in the registry. An unmatched code alone does not establish that a product is counterfeit.',
    qrUnknownTitle: 'BATCH NOT FOUND IN REGISTRY',
    qrUnknownDesc: 'No matching batch record was found. Check the code and consult the supplier or relevant authority if you need confirmation.',
    qrValidTitle: 'BATCH RECORD MATCH FOUND',
    antidoteHeading: 'First Aid & Antidote Guidance',
    draftBadge: 'DRAFT / UNVERIFIED PREVIEW',
    endorsedBadge: 'ISSUER REVIEW REQUIRED',
    draftDisclaimer: 'Draft / Unverified Preview — format checked; not legally endorsed until verified by an authorized issuer.',
    endorsedDisclaimer: 'This document is not an official certificate. Formal endorsement must be completed by the competent authority.',
    baseMarginLabel: (margin, range) => `${margin} Base Margin (${range})`,
    bundleActiveBadge: (bio, chem) => `1:3 Bio-Bundle Active (${bio} Bio + ${chem} Chem) — promo terms at checkout`,
    bundleTipBadge: 'Bundle Tip: Pair 1 Bio + 3 Chem SKUs (separate from base SKU margin)',
  },
  hi: {
    langToggledToast: 'भाषा हिंदी में बदली गई',
    heroHeadline: 'फसल सुरक्षा की खरीद, <span class="italic text-shield">अब आसान तरीके से।</span>',
    heroSubtext: 'लाइसेंस प्राप्त कृषि-इनपुट डीलरों और FPOs के लिए एक procurement platform। उत्पाद खोजें, उपलब्ध बैच जानकारी देखें और थोक ऑर्डर प्रबंधित करें।',
    heroPrimaryCta: 'होलसेल रेट देखें',
    heroSecondaryCta: 'बैच रिकॉर्ड देखें',
    addedCartonToast: 'कार्टन ऑर्डर शीट में जोड़ा गया',
    freeDeliveryUnlocked: '✓ ₹15,000+ ट्रायल ऑर्डर पर 48 घंटे में निःशुल्क डिलीवरी',
    addMoreForFreeDelivery: (amt) => `निःशुल्क डिलीवरी के लिए ${amt} और जोड़ें`,
    orderSheetEmpty: 'ऑर्डर शीट खाली है। रेट कार्ड से कार्टन जोड़ें।',
    grossOrderValue: 'कुल ऑर्डर मूल्य',
    upiCashDiscount: '2% UPI/RTGS कैश डिस्काउंट',
    netPayable: 'देय राशि',
    confirmOrderBtn: 'होलसेल ऑर्डर कन्फ़र्म करें',
    placingOrderBtn: 'ऑर्डर भेजा जा रहा है...',
    authRequiredMsg: 'ऑर्डर कन्फ़र्म करने से पहले Dealer Login (Phone OTP) से साइन इन करें।',
    emptyCartMsg: 'ऑर्डर शीट खाली है। कम से कम एक कार्टन जोड़ें।',
    duplicateOrderBlocked: 'ऑर्डर पहले से प्रोसेस हो रहा है।',
    orderConfirmedMsg: (id) => `होलसेल ऑर्डर कन्फ़र्म हुआ (${id})।`,
    qrInvalidFormat: 'कृपया मान्य बैच कोड दर्ज करें (3–40 अक्षर, अंक या हाइफ़न)।',
    qrFakeTitle: 'बैच रिकॉर्ड से मेल नहीं मिला',
    qrFakeDesc: 'इस डेमो कोड का रजिस्ट्री में कोई मिलान रिकॉर्ड नहीं है। केवल रिकॉर्ड न मिलने से उत्पाद नकली साबित नहीं होता।',
    qrUnknownTitle: 'रजिस्ट्री में बैच नहीं मिला',
    qrUnknownDesc: 'इस कोड से कोई बैच रिकॉर्ड नहीं मिला। कोड जांचें और पुष्टि के लिए सप्लायर या संबंधित प्राधिकारी से संपर्क करें।',
    qrValidTitle: 'बैच रिकॉर्ड का मिलान मिला',
    antidoteHeading: 'प्राथमिक उपचार और एंटीडोट निर्देश',
    draftBadge: 'ड्राफ्ट / असत्यापित पूर्वावलोकन',
    endorsedBadge: 'जारीकर्ता की समीक्षा आवश्यक',
    draftDisclaimer: 'ड्राफ्ट / असत्यापित पूर्वावलोकन — केवल प्रारूप जांचा गया है; सत्यापन के बिना मान्य प्रमाणपत्र नहीं।',
    endorsedDisclaimer: 'यह आधिकारिक प्रमाणपत्र नहीं है। औपचारिक पृष्ठांकन सक्षम प्राधिकारी द्वारा किया जाना चाहिए।',
    baseMarginLabel: (margin, range) => `${margin} मूल मार्जिन (${range})`,
    bundleActiveBadge: (bio, chem) => `1:3 बायो-बंडल सक्रिय (${bio} Bio + ${chem} Chem) — चेकआउट पर लागू`,
    bundleTipBadge: 'बंडल सुझाव: 1 Bio + 3 Chem SKU मिलाएं (मूल SKU मार्जिन से अलग)',
  },
};

function t(key) {
  const dict = I18N[state.lang] || I18N.en;
  if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
  return I18N.en[key];
}

function toPaise(rupees) {
  return Math.round(Number(rupees || 0) * 100);
}

function formatPaiseInr(paise) {
  const sign = paise < 0 ? '−' : '';
  const abs = Math.abs(Math.round(paise));
  const rupees = abs / 100;
  return `${sign}₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

const FALLBACK_DATA = {
  stakeholders: {
    retailers: {
      title: 'Agro-Input Retailers & Local Dealers',
      badge: 'Product traceability • Clear procurement',
      pain: 'Fear of spurious batches ruining farmer trust, tight Kharif/Rabi working capital, and opaque distributor schemes.',
      solution: 'Review available batch records, prepare draft dealer documents and compare listed wholesale pricing and applicable checkout terms.',
      stats: ['Product and batch information', 'Dealer document preparation', 'Wholesale order management']
    },
    fpos: {
      title: 'Farmer Producer Organizations (FPOs)',
      badge: 'Bulk procurement • Order visibility',
      pain: 'Delayed deliveries during pest surges and inconsistent batch quality across third-party aggregators.',
      solution: 'Explore available product documentation, consolidate procurement requirements and review order information.',
      stats: ['Bulk procurement planning', 'Available product documentation', 'Order status visibility']
    },
    formulators: {
      title: 'Crop-protection manufacturers',
      badge: 'Direct distribution • Batch records',
      pain: 'Manufacturers need clear product presentation, structured dealer access and better visibility of wholesale enquiries.',
      solution: 'Present product information to the dealer network and coordinate onboarding and wholesale orders through the platform.',
      stats: ['Product listing information', 'Dealer onboarding workflow', 'Wholesale order coordination']
    }
  },
  catalog: [
    { id: 'CLR-185', name: 'Chlorantraniliprole 18.5% SC', category: 'Insecticides', margin: '12%', price: 9600, pack: '10 × 150 ml', pest: 'Bollworm, Stem Borer', cir: 'CIR-9(4)-2025-8841' },
    { id: 'AZX-230', name: 'Azoxystrobin 23% SC', category: 'Fungicides', margin: '15%', price: 7400, pack: '10 × 250 ml', pest: 'Sheath Blight, Leaf Spot', cir: 'CIR-9(4)-2025-5410' },
    { id: 'BTR-500', name: 'Pretilachlor 50% EC', category: 'Herbicides', margin: '13%', price: 5200, pack: '4 × 5 L', pest: 'Annual Grasses & Sedges', cir: 'CIR-9(4)-2025-3309' },
    { id: 'NEM-150', name: 'Neem Oil (Azadirachtin 1500 ppm)', category: 'Bio-Pesticides & PGRs', margin: '28%', price: 4800, pack: '10 × 1 L', pest: 'Whitefly, Sucking Pests (Bio)', cir: 'CIR-9(3B)-2025-1102' }
  ],
  qrBatches: {
    'RA-CLR-2026-884': {
      valid: true,
      product: 'Chlorantraniliprole 18.5% SC',
      gtin: '8904123400884',
      mfg: 'Oct 2026',
      exp: 'Sep 2028',
      cir: 'CIR-9(4)-2025-8841',
      antidote: 'No specific antidote; treat symptomatically. Wash skin with soap & water.'
    }
  }
};

let STAKEHOLDERS = FALLBACK_DATA.stakeholders;
let CATALOG = FALLBACK_DATA.catalog;
let QR_BATCHES = FALLBACK_DATA.qrBatches;


async function loadPublicCatalog() {
  if (!API_BASE_URL) return;
  try {
    const response = await fetch(`${API_BASE_URL}/api/catalog`);
    if (!response.ok) return;
    const payload = await response.json();
    if (!Array.isArray(payload.catalog)) return;
    CATALOG = payload.catalog.map(product => ({
      id: product.id,
      name: product.name,
      category: product.category,
      margin: `${product.dealer_margin_pct}%`,
      price: Number(product.wholesale_price_inr),
      pack: product.pack_size,
      pest: product.target_pests,
      cir: product.cibrc_cir_no,
    }));
    renderCatalog();
    renderCart();
  } catch (_err) {
    // Keep the local demo catalogue available when the API is unreachable.
  }
}

let state = {
  lang: 'en',
  activeStakeholder: 'retailers',
  selectedCategory: 'All',
  searchQuery: '',
  cart: [],
  paymentMode: 'upi',
  lastFormIxPreview: null,
};

let toastTimer = null;

function showToast(msg) {
  const tEl = document.getElementById('toastBanner');
  tEl.textContent = msg;
  tEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => tEl.classList.add('hidden'), 2400);
}

// Single source of truth for cart & delivery totals in integer paise
function computeCartSummary() {
  let subtotalPaise = 0;
  let bioCount = 0;
  let chemCount = 0;
  let totalCartons = 0;

  for (const item of state.cart) {
    const prod = CATALOG.find(p => p.id === item.id);
    if (!prod) continue;
    const qty = Math.max(0, Math.floor(Number(item.qty) || 0));
    if (qty === 0) continue;
    totalCartons += qty;
    subtotalPaise += toPaise(prod.price) * qty;
    if (prod.category.includes('Bio')) bioCount += qty;
    else chemCount += qty;
  }

  const discountPaise = state.paymentMode === 'upi'
    ? Math.round((subtotalPaise * UPI_RTGS_DISCOUNT_BPS) / 10000)
    : 0;
  // Keep the estimate aligned with the current order API tariff:
  // free delivery at ₹15,000+, otherwise ₹420.
  const deliveryFeePaise = subtotalPaise >= FREE_DELIVERY_THRESHOLD_PAISE ? 0 : (totalCartons > 0 ? 42000 : 0);
  const netPayablePaise = subtotalPaise - discountPaise + deliveryFeePaise;
  const remainingForFreeDeliveryPaise = Math.max(0, FREE_DELIVERY_THRESHOLD_PAISE - subtotalPaise);
  const qualifiesFreeDelivery = subtotalPaise >= FREE_DELIVERY_THRESHOLD_PAISE;
  const deliveryPct = Math.min(100, Math.round((subtotalPaise / FREE_DELIVERY_THRESHOLD_PAISE) * 100));

  return {
    totalCartons,
    subtotalPaise,
    discountPaise,
    deliveryFeePaise,
    netPayablePaise,
    remainingForFreeDeliveryPaise,
    qualifiesFreeDelivery,
    deliveryPct,
    bioCount,
    chemCount,
    bundleMet: bioCount >= 1 && chemCount >= 1,
  };
}

// Accessible mobile navigation
const mobileMenuButton = document.getElementById('mobileMenuBtn');
const mobileMenu = document.getElementById('mobileMenu');
function setMobileMenu(open) {
  mobileMenu.classList.toggle('hidden', !open);
  mobileMenuButton.setAttribute('aria-expanded', String(open));
}
mobileMenuButton.addEventListener('click', () => {
  setMobileMenu(mobileMenu.classList.contains('hidden'));
});
document.querySelectorAll('.mob-link').forEach(link => {
  link.addEventListener('click', () => setMobileMenu(false));
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') setMobileMenu(false);
});
const footerYear = document.getElementById('footerYear');
if (footerYear) footerYear.textContent = String(new Date().getFullYear());

// Language Toggle
function applyLanguage() {
  const toggleBtn = document.getElementById('langToggleBtn');
  if (toggleBtn) toggleBtn.textContent = state.lang === 'hi' ? 'हिं ✓' : 'EN / हिं';

  document.getElementById('heroHeadline').innerHTML = t('heroHeadline');
  document.getElementById('heroSubtext').textContent = t('heroSubtext');

  const cta1 = document.getElementById('heroPrimaryCta');
  if (cta1 && cta1.firstElementChild) cta1.firstElementChild.textContent = t('heroPrimaryCta');
  const cta2 = document.getElementById('heroSecondaryCta');
  if (cta2) cta2.textContent = t('heroSecondaryCta');

  renderStakeholder();
  renderCatalog();
  renderCart();
  renderFormIxCard();
  updateAuthUi();

  const currentQrInput = document.getElementById('qrCodeInput').value;
  if (currentQrInput.trim()) {
    renderQrResult(currentQrInput);
  } else {
    renderQrIdle();
  }
}

document.getElementById('langToggleBtn').addEventListener('click', () => {
  state.lang = state.lang === 'en' ? 'hi' : 'en';
  applyLanguage();
  showToast(t('langToggledToast'));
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
      <div class="font-mono text-[11px] uppercase tracking-widest text-amberx font-semibold">${escapeHtml(data.badge)}</div>
      <h3 class="font-serif text-2xl sm:text-3xl font-semibold text-ink">${escapeHtml(data.title)}</h3>
      <div class="grid sm:grid-cols-2 gap-5 pt-2">
        <div class="border-l-2 border-rose-400 pl-4">
          <div class="font-mono text-[10px] uppercase tracking-wider text-rose-700 font-semibold mb-1">Industry Pain Point</div>
          <p class="text-sm text-muted leading-relaxed">${escapeHtml(data.pain)}</p>
        </div>
        <div class="border-l-2 border-shield pl-4">
          <div class="font-mono text-[10px] uppercase tracking-wider text-shield font-semibold mb-1">RakshaAgro Advantage</div>
          <p class="text-sm text-ink leading-relaxed">${escapeHtml(data.solution)}</p>
        </div>
      </div>
    </div>
    <div class="lg:col-span-5 bg-white border hairline rounded-xl p-5 space-y-3">
      <div class="font-mono text-[10px] uppercase tracking-widest text-muted pb-2 border-b hairline">Platform workflow</div>
      ${data.stats.map((s, idx) => `
        <div class="flex items-center justify-between py-2 border-b hairline last:border-b-0 text-sm">
          <span class="font-semibold text-ink">${escapeHtml(s)}</span>
          <span class="font-mono text-xs text-shield">0${idx + 1}</span>
        </div>
      `).join('')}
    </div>
  `;
}

document.querySelectorAll('.stakeholder-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    state.activeStakeholder = btn.dataset.stakeholder;
    renderStakeholder();
  });
});

// Catalog & Margin Badges
function renderCatalog() {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = CATALOG.filter(item => {
    const matchCat = state.selectedCategory === 'All' || item.category === state.selectedCategory;
    const matchSearch = !q
      || item.name.toLowerCase().includes(q)
      || item.pest.toLowerCase().includes(q)
      || item.cir.toLowerCase().includes(q);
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
    const catRange = CATEGORY_MARGIN_RANGES[item.category] || item.margin;
    const marginText = '';

    return `
      <div class="bg-white rounded-xl border hairline p-5 flex flex-col justify-between hover:border-shield/50 transition">
        <div>
          <div class="flex items-start justify-between gap-2 mb-3">
            <span class="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider ${item.category.includes('Bio') ? 'text-shield font-semibold' : 'text-muted'}">${packIcon}${escapeHtml(item.category)}</span>
            
          </div>
          <h3 class="font-bold text-ink text-[15px] leading-snug">${escapeHtml(item.name)}</h3>
          <p class="text-xs text-muted mt-1">${escapeHtml(item.pest)}</p>
          <div class="mt-3 pt-2.5 border-t hairline flex items-center justify-between text-[11px] font-mono text-muted">
            <span>${escapeHtml(item.pack)}</span>
            <span>${escapeHtml(item.cir)}</span>
          </div>
        </div>
        <div class="mt-4 pt-3 border-t hairline flex items-center justify-between gap-3">
          <div>
            <div class="text-[10px] font-mono uppercase text-muted">Wholesale case price</div>
            <div class="font-mono text-lg font-bold text-ink tabular-nums">${formatPaiseInr(toPaise(item.price))}</div>
          </div>
          <button type="button" data-add-id="${escapeHtml(item.id)}" class="add-to-cart-btn px-3.5 py-2 rounded-lg bg-ink hover:bg-shield text-white text-xs font-semibold transition cursor-pointer">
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
      showToast(t('addedCartonToast'));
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

// Cart Drawer & Sticky Bar Sync
function renderCart() {
  const summary = computeCartSummary();
  document.getElementById('cartCountBadge').textContent = summary.totalCartons;

  document.getElementById('bundleStatusPill').innerHTML = summary.bundleMet
    ? `<span class="text-shield font-semibold">✓ ${t('bundleActiveBadge')(summary.bioCount, summary.chemCount)}</span>`
    : `<span class="text-amberx font-semibold">${t('bundleTipBadge')}</span>`;

  document.getElementById('deliveryProgressBar').style.width = `${summary.deliveryPct}%`;
  document.getElementById('deliveryProgressPct').textContent = `${summary.deliveryPct}%`;
  document.getElementById('deliveryProgressLabel').textContent = summary.qualifiesFreeDelivery
    ? t('freeDeliveryUnlocked')
    : t('addMoreForFreeDelivery')(formatPaiseInr(summary.remainingForFreeDeliveryPaise));

  const container = document.getElementById('cartItemsContainer');
  if (state.cart.length === 0) {
    container.innerHTML = `<div class="text-center py-12 text-xs text-muted">${t('orderSheetEmpty')}</div>`;
  } else {
    container.innerHTML = state.cart.map(c => {
      const prod = CATALOG.find(p => p.id === c.id);
      if (!prod) return '';
      const linePaise = toPaise(prod.price) * c.qty;
      return `
        <div class="p-3.5 rounded-xl border hairline bg-canvas flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="font-bold text-xs text-ink truncate">${escapeHtml(prod.name)}</div>
            <div class="font-mono text-[11px] text-muted">${escapeHtml(prod.pack)} • ${formatPaiseInr(linePaise)}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" data-qty-id="${escapeHtml(prod.id)}" data-delta="-1" class="qty-btn w-7 h-7 rounded border hairline bg-white font-mono text-xs font-bold cursor-pointer">−</button>
            <span class="font-mono text-xs font-bold w-5 text-center">${c.qty}</span>
            <button type="button" data-qty-id="${escapeHtml(prod.id)}" data-delta="1" class="qty-btn w-7 h-7 rounded border hairline bg-white font-mono text-xs font-bold cursor-pointer">+</button>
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

  document.getElementById('cartSummary').innerHTML = `
    <div class="flex justify-between text-muted"><span>${t('grossOrderValue')}</span><span class="font-mono">${formatPaiseInr(summary.subtotalPaise)}</span></div>
    <div class="flex justify-between text-shield font-semibold"><span>${t('upiCashDiscount')}</span><span class="font-mono">−${formatPaiseInr(summary.discountPaise)}</span></div>
    <div class="flex justify-between text-muted"><span>Delivery fee</span><span class="font-mono">${formatPaiseInr(summary.deliveryFeePaise)}</span></div>
    <div class="flex justify-between font-bold text-ink text-sm pt-1.5 border-t hairline"><span>${t('netPayable')}</span><span class="font-mono">${formatPaiseInr(summary.netPayablePaise)}</span></div>
    <p class="text-[10px] leading-relaxed text-muted">First-trial-order extra 2% UPI/RTGS discount is subject to dealer order history and will be confirmed by the server when you submit the order.</p>
  `;

  const modeTag = state.paymentMode === 'upi' ? 'UPI 2% CD' : 'BNPL 0% CD';
  document.getElementById('mobOrderMeta').textContent =
    `${summary.totalCartons} cartons • ${modeTag} | ${formatPaiseInr(summary.netPayablePaise)}`;
}

// Drawer open/close & payment mode
function setCartDrawerOpen(open) {
  const drawer = document.getElementById('cartDrawer');
  if (open) drawer.classList.remove('translate-x-full');
  else drawer.classList.add('translate-x-full');
}
document.getElementById('openCartBtn').addEventListener('click', () => setCartDrawerOpen(true));
document.getElementById('mobOpenCartBtn').addEventListener('click', () => setCartDrawerOpen(true));
document.getElementById('closeCartBtn').addEventListener('click', () => setCartDrawerOpen(false));

document.querySelectorAll('.pay-mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.paymentMode = btn.dataset.pay;
    document.querySelectorAll('.pay-mode-btn').forEach(b => {
      const active = b.dataset.pay === state.paymentMode;
      b.className = active
        ? 'pay-mode-btn px-3 py-2 rounded-lg border border-shield bg-emerald-50 text-shield font-semibold cursor-pointer'
        : 'pay-mode-btn px-3 py-2 rounded-lg border hairline bg-white text-muted font-semibold cursor-pointer';
    });
    renderCart();
  });
});

// Session-Gated Order Confirmation with Duplicate-Order Guard
function setCheckoutFeedback(msg, isError = false) {
  const box = document.getElementById('checkoutFeedback');
  if (!msg) {
    box.className = 'hidden rounded-lg p-2.5 text-xs';
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.className = isError
    ? 'rounded-lg p-2.5 text-xs bg-rose-50 border border-rose-200 text-rose-800'
    : 'rounded-lg p-2.5 text-xs bg-emerald-50 border border-emerald-200 text-shield';
}

document.getElementById('checkoutBtn').addEventListener('click', async () => {
  if (isPlacingOrder) {
    setCheckoutFeedback(t('duplicateOrderBlocked'), true);
    return;
  }

  const summary = computeCartSummary();
  if (summary.totalCartons === 0) {
    setCheckoutFeedback(t('emptyCartMsg'), true);
    return;
  }

  // Do not submit stale fallback-catalogue items or invalid quantities.
  const invalidCartItem = state.cart.find(item => {
    const product = CATALOG.find(entry => entry.id === item.id);
    return !product || !Number.isFinite(Number(product.price)) || Number(product.price) <= 0 ||
      !Number.isInteger(Number(item.qty)) || Number(item.qty) < 1 || Number(item.qty) > 500;
  });
  if (invalidCartItem) {
    setCheckoutFeedback('Your order sheet contains an unavailable product or invalid quantity. Refresh the catalogue and review your order.', true);
    return;
  }

  if (API_BASE_URL && !authToken) {
    setCheckoutFeedback(t('authRequiredMsg'), true);
    document.getElementById('authModal').classList.remove('hidden');
    return;
  }

  isPlacingOrder = true;
  const checkoutBtn = document.getElementById('checkoutBtn');
  checkoutBtn.disabled = true;
  checkoutBtn.textContent = t('placingOrderBtn');
  setCheckoutFeedback('');

  if (!pendingIdempotencyKey) {
    pendingIdempotencyKey = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));
  }

  try {
    if (API_BASE_URL) {
      const res = await fetch(`${API_BASE_URL}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
          'Idempotency-Key': pendingIdempotencyKey,
        },
        body: JSON.stringify({
          payment_mode: state.paymentMode === 'upi' ? 'upi_rtgs' : 'nbfc_bnpl',
          items: state.cart.map(c => ({ product_id: c.id, qty_cases: c.qty })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCheckoutFeedback(data.error || 'Could not confirm order.', true);
        return;
      }
      const savedOrderId = data.order?.id || data.order_id || data.id || 'saved';
      // No payment gateway is connected yet: do not imply the order is paid or confirmed.
      // Keep the cart and idempotency key so a retry cannot create a duplicate order.
      setCheckoutFeedback(
        state.paymentMode === 'upi'
          ? `Order request ${savedOrderId} is saved, but payment is still pending. Contact RakshaAgro to arrange UPI/RTGS settlement. This is not a paid or confirmed order.`
          : `BNPL order request ${savedOrderId} is saved and awaiting partner credit approval. This is not yet a confirmed order.`,
        false
      );
    } else {
      pendingIdempotencyKey = null;
      const demoId = `RA-ORD-${Math.floor(100000 + Math.random() * 900000)}`;
      state.cart = [];
      renderCart();
      setCheckoutFeedback(t('orderConfirmedMsg')(demoId), false);
    }
  } catch (_err) {
    setCheckoutFeedback('Network error while confirming order. Please retry.', true);
  } finally {
    isPlacingOrder = false;
    checkoutBtn.disabled = false;
    checkoutBtn.textContent = t('confirmOrderBtn');
  }
});

// Dealer Auth Modal (OTP)
function updateAuthUi() {
  const statusEl = document.getElementById('authSessionStatus');
  const loginBtn = document.getElementById('openAuthModalBtn');
  if (authToken && activeProfile) {
    const label = activeProfile.role === 'farmer'
      ? (activeProfile.full_name || activeProfile.phone || 'Farmer')
      : (activeDealer?.shop_name || activeProfile.phone || 'Dealer');
    statusEl.textContent = `Status: Verified session (${label})`;
    loginBtn.textContent = label;
  } else {
    statusEl.textContent = 'Status: Signed out (OTP verification required for live order submission)';
    loginBtn.textContent = 'Login / Sign up';
  }
}

document.getElementById('openAuthModalBtn').addEventListener('click', () => {
  document.getElementById('authModal').classList.remove('hidden');
});
document.getElementById('closeAuthModalBtn').addEventListener('click', () => {
  document.getElementById('authModal').classList.add('hidden');
});

function normalizeIndianPhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  const national = digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits;
  return /^[6-9][0-9]{9}$/.test(national) ? `+91${national}` : null;
}
function setAuthFeedback(message, isError = false) {
  const el = document.getElementById('authFeedback');
  if (!el) return;
  el.textContent = message;
  el.className = isError
    ? 'text-xs rounded-lg p-2.5 bg-rose-50 border border-rose-200 text-rose-800'
    : 'text-xs rounded-lg p-2.5 bg-emerald-50 border border-emerald-200 text-shield';
  el.classList.toggle('hidden', !message);
}
async function readApiResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}). Please try again.`);
  return data;
}
async function sendLoginOtp() {
  const phoneInput = document.getElementById('dealerPhoneInput');
  const sendBtn = document.getElementById('sendOtpBtn');
  const phone = normalizeIndianPhone(phoneInput.value);
  if (!phone) {
    setAuthFeedback('Enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9.', true);
    phoneInput.focus(); return;
  }
  if (!API_BASE_URL) {
    setAuthFeedback('Login service is not configured. Please contact support.', true); return;
  }
  sendBtn.disabled = true; sendBtn.textContent = 'Sending OTP…'; setAuthFeedback('');
  try {
    await readApiResponse(await fetch(`${API_BASE_URL}/api/auth/send-otp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone })
    }));
    phoneInput.value = phone;
    setAuthFeedback('OTP sent. Check your SMS inbox. It may take a minute to arrive.');
    document.getElementById('dealerOtpInput').focus();
  } catch (error) {
    setAuthFeedback(error.message || 'Could not send OTP. Please try again.', true);
  } finally {
    sendBtn.disabled = false; sendBtn.textContent = 'Resend OTP';
  }
}
async function verifyLoginOtp() {
  const phoneInput = document.getElementById('dealerPhoneInput');
  const otpInput = document.getElementById('dealerOtpInput');
  const verifyBtn = document.getElementById('verifyOtpBtn');
  const phone = normalizeIndianPhone(phoneInput.value);
  const otp = otpInput.value.trim();
  if (!phone) {
    setAuthFeedback('Enter a valid 10-digit Indian mobile number first.', true);
    phoneInput.focus(); return;
  }
  if (!/^[0-9]{6}$/.test(otp)) {
    setAuthFeedback('Enter the 6-digit OTP sent to your phone.', true);
    otpInput.focus(); return;
  }
  if (!API_BASE_URL) {
    setAuthFeedback('Login service is not configured. Please contact support.', true); return;
  }
  verifyBtn.disabled = true; verifyBtn.textContent = 'Verifying…'; setAuthFeedback('');
  try {
    const data = await readApiResponse(await fetch(`${API_BASE_URL}/api/auth/verify-otp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp })
    }));
    const token = data.access_token || data.token;
    if (!token || !data.profile || !['farmer', 'dealer'].includes(data.profile.role)) {
      throw new Error('Login response was incomplete. Please request a new OTP.');
    }
    authToken = token; activeProfile = data.profile; activeDealer = data.dealer || null;
    updateAuthUi(); setCheckoutFeedback('');
    document.getElementById('authModal').classList.add('hidden');
    otpInput.value = ''; setAuthFeedback('');
    showToast(`${activeProfile.role === 'farmer' ? 'Farmer' : 'Dealer'} account verified`);
    window.location.hash = activeProfile.role === 'farmer' ? '#farmer-dashboard' : '#dealer-dashboard';
    showRoleDashboard();
  } catch (error) {
    setAuthFeedback(error.message || 'OTP verification failed. Check the code and try again.', true);
    otpInput.select();
  } finally {
    verifyBtn.disabled = false; verifyBtn.textContent = 'Verify & Sign In';
  }
}
document.getElementById('sendOtpBtn').addEventListener('click', sendLoginOtp);
document.getElementById('verifyOtpBtn').addEventListener('click', verifyLoginOtp);
document.getElementById('dealerPhoneInput').addEventListener('keydown', event => {
  if (event.key === 'Enter') sendLoginOtp();
});
document.getElementById('dealerOtpInput').addEventListener('keydown', event => {
  if (event.key === 'Enter') verifyLoginOtp();
});

// QR Batch Lookup with Normalization, Validation, Stale-State Reset & FAKE-999 Branching
function renderQrIdle() {
  document.getElementById('qrResultBox').innerHTML = `
    <div class="font-mono text-xs uppercase tracking-widest text-muted">Batch Inspector Ready</div>
    <p class="text-sm text-muted mt-2">Enter or select a batch code to inspect CIB&amp;RC registration, shelf-life dates, and first-aid/antidote notes.</p>
  `;
}

function renderAntidoteBlock(antidoteText) {
  return `
    <div class="mt-4 pt-3 border-t hairline">
      <div class="font-mono text-[10px] uppercase tracking-widest text-amberx font-semibold">${t('antidoteHeading')}</div>
      <p class="text-xs text-ink mt-1 leading-relaxed">${escapeHtml(antidoteText || 'Treat symptomatically; consult registered physician with product label.')}</p>
    </div>
  `;
}

async function renderQrResult(rawInput) {
  const box = document.getElementById('qrResultBox');
  // Clear stale result immediately before evaluating or fetching
  box.innerHTML = `<div class="font-mono text-xs text-muted">Checking batch registry...</div>`;

  const code = String(rawInput || '').trim().toUpperCase();
  if (!code || !BATCH_CODE_PATTERN.test(code)) {
    box.innerHTML = `
      <div class="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-1">
        <div class="font-mono text-xs font-bold text-amber-900">INVALID BATCH FORMAT</div>
        <p class="text-xs text-amber-800">${t('qrInvalidFormat')}</p>
      </div>
    `;
    return;
  }

  if (code === 'FAKE-999' || code.startsWith('FAKE-')) {
    box.innerHTML = `
      <div class="rounded-xl border border-rose-300 bg-rose-50 p-5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs font-bold text-rose-800">${t('qrFakeTitle')}</span>
          <span class="font-mono text-xs px-2 py-0.5 rounded bg-rose-200 text-rose-900">${escapeHtml(code)}</span>
        </div>
        <p class="text-xs text-rose-900 leading-relaxed">${t('qrFakeDesc')}</p>
        ${renderAntidoteBlock('If accidental exposure occurs, wash skin/eyes with clean water for 15 minutes and seek medical care immediately.')}
      </div>
    `;
    return;
  }

  let record = QR_BATCHES[code] || null;
  if (!record && API_BASE_URL) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/verify/${encodeURIComponent(code)}`);
      if (res.ok) {
        const apiData = await res.json();
        if (apiData?.valid && apiData.batch) {
          const batch = apiData.batch;
          record = {
            product: batch.products?.name || 'Product details unavailable',
            gtin: batch.gtin,
            cir: batch.products?.cibrc_cir_no,
            mfg: batch.mfg_date,
            exp: batch.exp_date,
            antidote: batch.antidote_instructions,
          };
        } else if (apiData?.valid && apiData.product) {
          // Retain compatibility with any legacy flat response.
          record = apiData;
        }
      }
    } catch (_err) {
      // Fall through to unknown state
    }
  }

  if (!record) {
    box.innerHTML = `
      <div class="rounded-xl border border-stone-300 bg-white p-5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs font-bold text-ink">${t('qrUnknownTitle')}</span>
          <span class="font-mono text-xs px-2 py-0.5 rounded bg-stonewarm text-ink">${escapeHtml(code)}</span>
        </div>
        <p class="text-xs text-muted">${t('qrUnknownDesc')}</p>
      </div>
    `;
    return;
  }

  box.innerHTML = `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b hairline">
        <div>
          <span class="inline-block px-2.5 py-0.5 rounded bg-emerald-100 text-shield font-mono text-[11px] font-bold">${t('qrValidTitle')}</span>
          <h3 class="font-bold text-base text-ink mt-1.5">${escapeHtml(record.product || code)}</h3>
        </div>
        <span class="font-mono text-xs text-muted">${escapeHtml(code)}</span>
      </div>
      <dl class="grid sm:grid-cols-2 gap-3 text-xs font-mono">
        <div><dt class="text-muted">GTIN</dt><dd class="text-ink font-semibold mt-0.5">${escapeHtml(record.gtin || '—')}</dd></div>
        <div><dt class="text-muted">CIB&amp;RC Reg.</dt><dd class="text-ink font-semibold mt-0.5">${escapeHtml(record.cir || '—')}</dd></div>
        <div><dt class="text-muted">Mfg Date</dt><dd class="text-ink font-semibold mt-0.5">${escapeHtml(record.mfg || '—')}</dd></div>
        <div><dt class="text-muted">Expiry Date</dt><dd class="text-ink font-semibold mt-0.5">${escapeHtml(record.exp || '—')}</dd></div>
      </dl>
      ${renderAntidoteBlock(record.antidote)}
    </div>
  `;
}

document.getElementById('qrLookupForm').addEventListener('submit', (e) => {
  e.preventDefault();
  renderQrResult(document.getElementById('qrCodeInput').value);
});

document.querySelectorAll('.sample-qr-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const val = btn.dataset.sampleQr;
    document.getElementById('qrCodeInput').value = val;
    renderQrResult(val);
  });
});

// Form IX Validation & Draft/Endorsed Preview
function validateFormIxPayload() {
  const shopName = document.getElementById('kycShop').value.trim();
  const district = document.getElementById('kycDistrict').value.trim() || 'Not specified';
  const licenseNo = document.getElementById('kycLicense').value.trim().toUpperCase();
  const gstin = document.getElementById('kycGst').value.trim().toUpperCase();

  const errors = [];
  if (shopName.length < 3) {
    errors.push('Shop / Agro Center Name is required (at least 3 characters).');
  }
  if (!LICENSE_PATTERN.test(licenseNo)) {
    errors.push('Form VIII Retail License No. must be 5–32 alphanumeric characters (/, - allowed).');
  }
  if (!GSTIN_PATTERN.test(gstin)) {
    errors.push('GSTIN must follow the 15-character Indian format (e.g., 06AABCK1234F1Z5).');
  } else if (!VALID_GSTIN_STATE_CODES.has(gstin.slice(0, 2))) {
    errors.push(`Invalid GSTIN state code "${gstin.slice(0, 2)}".`);
  }

  return {
    valid: errors.length === 0,
    errors,
    payload: { shop_name: shopName, district, form_viii_retail_no: licenseNo, gstin },
  };
}

function renderValidationErrors(errors) {
  const errBox = document.getElementById('formIxValidationBox');
  if (!errors || errors.length === 0) {
    errBox.className = 'hidden rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-1';
    errBox.innerHTML = '';
    return;
  }
  errBox.className = 'rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-1';
  errBox.innerHTML = errors.map(err => `<div>• ${escapeHtml(err)}</div>`).join('');
}

function renderFormIxCard() {
  const card = document.getElementById('formIxPreviewCard');
  const preview = state.lastFormIxPreview;
  if (!preview) {
    card.innerHTML = `
      <div class="flex items-center justify-between gap-2 pb-3 border-b hairline">
        <span class="font-mono text-[11px] uppercase tracking-widest text-muted">Form IX Preview</span>
        <span class="px-2.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono text-[10px] font-bold">${t('draftBadge')}</span>
      </div>
      <p class="text-xs text-muted leading-relaxed">${t('draftDisclaimer')}</p>
    `;
    return;
  }

  const isEndorsed = Boolean(preview.endorsed && authToken);
  const badgeClass = isEndorsed
    ? 'bg-emerald-100 text-shield'
    : 'bg-amber-100 text-amber-900';
  const badgeLabel = isEndorsed ? t('endorsedBadge') : t('draftBadge');
  const disclaimer = isEndorsed ? t('endorsedDisclaimer') : t('draftDisclaimer');

  card.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b hairline">
      <div>
        <div class="font-mono text-[10px] uppercase tracking-widest text-muted">Insecticides Rules, 1971 • Rule 10(4A)</div>
        <h3 class="font-bold text-base text-ink mt-0.5">${escapeHtml(preview.shop_name)}</h3>
      </div>
      <span class="px-2.5 py-1 rounded ${badgeClass} font-mono text-[10px] font-bold">${badgeLabel}</span>
    </div>
    <dl class="grid sm:grid-cols-2 gap-3 text-xs font-mono">
      <div><dt class="text-muted">District</dt><dd class="text-ink font-semibold mt-0.5">${escapeHtml(preview.district)}</dd></div>
      <div><dt class="text-muted">Form VIII License</dt><dd class="text-ink font-semibold mt-0.5">${escapeHtml(preview.form_viii_retail_no)}</dd></div>
      <div class="sm:col-span-2"><dt class="text-muted">GSTIN (HSN 3808)</dt><dd class="text-ink font-semibold mt-0.5">${escapeHtml(preview.gstin)}</dd></div>
    </dl>
    <div class="p-3 rounded-lg bg-canvas border hairline text-[11px] text-muted leading-relaxed">${disclaimer}</div>
  `;
}

document.getElementById('formIxForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const check = validateFormIxPayload();
  renderValidationErrors(check.errors);
  if (!check.valid) return;
  state.lastFormIxPreview = { ...check.payload, endorsed: false };
  renderFormIxCard();
  showToast('Draft preview generated after validation');
});

document.getElementById('printFormIxBtn').addEventListener('click', async () => {
  const check = validateFormIxPayload();
  renderValidationErrors(check.errors);
  if (!check.valid) {
    showToast('Fix Form IX validation errors first');
    return;
  }

  const button = document.getElementById('printFormIxBtn');
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Preparing draft PDF...';

  try {
    if (!API_BASE_URL || !authToken) {
      state.lastFormIxPreview = { ...check.payload, endorsed: false };
      renderFormIxCard();
      showToast('Draft preview ready. A verified dealer session is required to request the PDF.');
      return;
    }

    const res = await fetch(`${API_BASE_URL}/api/kyc/form-ix`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`,
      },
      body: JSON.stringify(check.payload),
    });

    if (!res.ok) {
      let message = 'The draft PDF could not be generated.';
      try {
        const data = await res.json();
        if (data?.error) message = data.error;
      } catch (_err) {
        // Keep the safe fallback message when the server response is not JSON.
      }
      setCheckoutFeedback(message, true);
      showToast(message);
      return;
    }

    const pdfBlob = await res.blob();
    if (pdfBlob.type !== 'application/pdf' || pdfBlob.size === 0) {
      throw new Error('The server did not return a valid PDF document.');
    }

    const downloadUrl = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `FormIX_${check.payload.form_viii_retail_no.replace(/\\W+/g, '_')}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);

    state.lastFormIxPreview = { ...check.payload, endorsed: false };
    renderFormIxCard();
    showToast('Form IX draft PDF downloaded — authority issuance required');
  } catch (err) {
    const message = err?.message || 'Network error while generating the Form IX draft PDF.';
    setCheckoutFeedback(message, true);
    showToast(message);
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
});

// Margin Chart
// Initial Render
applyLanguage();



// Role-based dashboard rendering and farmer self-service forms.
function showRoleDashboard() {
  const root = document.getElementById('roleDashboard');
  if (!root) return;
  const wantsDashboard = location.hash === '#farmer-dashboard' || location.hash === '#dealer-dashboard';
  if (!wantsDashboard) { root.classList.add('hidden'); return; }
  if (!authToken || !activeProfile?.role) {
    root.classList.add('hidden');
    document.getElementById('authModal')?.classList.remove('hidden');
    return;
  }
  root.classList.remove('hidden');
  const farmer = activeProfile.role === 'farmer';
  if (farmer) loadDealerApplicationState();
  document.getElementById('farmerDashboard').classList.toggle('hidden', !farmer);
  document.getElementById('dealerDashboard').classList.toggle('hidden', farmer);
  document.getElementById('dashboardTitle').textContent = farmer ? 'Farmer Dashboard' : 'Dealer Dashboard';
  document.getElementById('dashboardSubtitle').textContent = farmer
    ? 'Your crops, farm profile and support enquiries in one place.'
    : 'Wholesale catalogue, KYC, Form IX and procurement tools.';
  document.querySelector('main')?.classList.add('hidden');
}
window.addEventListener('hashchange', showRoleDashboard);
document.getElementById('dashboardSignOut')?.addEventListener('click', () => {
  authToken = null; activeDealer = null; activeProfile = null;
  document.querySelector('main')?.classList.remove('hidden');
  document.getElementById('roleDashboard')?.classList.add('hidden');
  location.hash = '#top'; showToast('Signed out');
});
document.getElementById('dealerOpenCart')?.addEventListener('click', () => document.getElementById('openCartBtn')?.click());
document.getElementById('farmerProfileForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const payload = Object.fromEntries(form.entries());
  payload.crops = (payload.crops || '').split(',').map(x => x.trim()).filter(Boolean);
  payload.land_acres = payload.land_acres ? Number(payload.land_acres) : null;
  try {
    const response = await fetch(`${API_BASE_URL}/api/farmer/profile`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    document.getElementById('dashboardFeedback').textContent = response.ok ? 'Farm profile saved.' : (data.error || 'Could not save profile.');
  } catch { document.getElementById('dashboardFeedback').textContent = 'API unavailable. Try again later.'; }
});
document.getElementById('farmerEnquiryForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  try {
    const response = await fetch(`${API_BASE_URL}/api/farmer/enquiries`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    document.getElementById('dashboardFeedback').textContent = response.ok ? `Enquiry submitted (${data.enquiry.id}).` : (data.error || 'Could not submit enquiry.');
    if (response.ok) event.currentTarget.reset();
  } catch { document.getElementById('dashboardFeedback').textContent = 'API unavailable. Try again later.'; }
});
async function loadDealerApplicationState() {
  if (!authToken || activeProfile?.role !== 'farmer') return;
  const feedback = document.getElementById('dealerApplicationFeedback');
  const statusBox = document.getElementById('dealerApplicationStatus');
  const form = document.getElementById('dealerApplicationForm');
  const hubSelect = document.getElementById('dealerApplicationHub');
  try {
    const [hubResponse, applicationResponse] = await Promise.all([
      fetch(`${API_BASE_URL}/api/hubs`),
      fetch(`${API_BASE_URL}/api/dealer/applications/me`, { headers: { Authorization: `Bearer ${authToken}` } })
    ]);
    const hubData = await hubResponse.json();
    if (hubResponse.ok && hubSelect) {
      const current = hubSelect.value;
      hubSelect.innerHTML = '<option value="">Select fulfillment hub</option>';
      (hubData.hubs || []).forEach(hub => {
        const option = document.createElement('option');
        option.value = hub.id;
        option.textContent = [hub.name, hub.district, hub.state].filter(Boolean).join(' — ');
        hubSelect.appendChild(option);
      });
      if (current) hubSelect.value = current;
      if (!(hubData.hubs || []).length) hubSelect.innerHTML = '<option value="">No active hubs available</option>';
    }
    if (applicationResponse.ok) {
      const appData = await applicationResponse.json();
      const application = appData.application;
      if (application && statusBox) {
        statusBox.classList.remove('hidden');
        statusBox.textContent = `Latest application for ${application.shop_name}: ${application.status.toUpperCase()} (submitted ${new Date(application.created_at).toLocaleDateString()}).`;
        if (application.status === 'pending' || application.status === 'approved') {
          form?.classList.add('hidden');
        }
      } else if (statusBox) {
        statusBox.classList.add('hidden');
      }
    }
  } catch (_err) {
    if (feedback) feedback.textContent = 'Could not load hub or application status. Please refresh and try again.';
  }
}

document.getElementById('dealerApplicationForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const feedback = document.getElementById('dealerApplicationFeedback');
  if (!authToken || activeProfile?.role !== 'farmer') {
    feedback.textContent = 'Sign in with your phone OTP first to submit a dealer application.';
    return;
  }
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  payload.gstin = String(payload.gstin || '').trim().toUpperCase();
  payload.form_viii_retail_no = String(payload.form_viii_retail_no || '').trim().toUpperCase();
  const gstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  const licensePattern = /^[A-Z0-9/\\-]{5,32}$/;
  if (!gstinPattern.test(payload.gstin)) {
    feedback.textContent = 'Enter a valid 15-character GSTIN.';
    return;
  }
  if (!licensePattern.test(payload.form_viii_retail_no)) {
    feedback.textContent = 'Enter a valid Form VIII licence number (5–32 letters, numbers, / or -).';
    return;
  }
  try {
    const response = await fetch(`${API_BASE_URL}/api/dealer/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    feedback.textContent = response.ok
      ? 'Application submitted for review. Dealer access will be enabled after approval and KYC verification.'
      : (data.error || 'Could not submit dealer application.');
    if (response.ok) {
      event.currentTarget.reset();
      await loadDealerApplicationState();
    }
  } catch (_err) {
    feedback.textContent = 'API unavailable. Please try again later.';
  }
});

document.addEventListener('DOMContentLoaded', () => {
  showRoleDashboard();
  loadPublicCatalog();
});
