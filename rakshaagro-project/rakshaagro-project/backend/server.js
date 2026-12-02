require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { createClient } = require('@supabase/supabase-js');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const app = express();
app.set('trust proxy', 1); // Required for express-rate-limit behind Vercel proxy
app.use(helmet());

// Normalize ALLOWED_ORIGIN (supports comma-separated list and strips trailing slashes)
const rawOrigins = (process.env.ALLOWED_ORIGIN || '*')
  .split(',')
  .map(o => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || rawOrigins.includes('*') || rawOrigins.includes(origin.replace(/\/+$/, ''))) {
      return cb(null, true);
    }
    return cb(new Error('Not allowed by CORS'));
  }
}));

app.use(express.json({ limit: '1mb' }));
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, max: 200 }));

const supabase = (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  : null;

function requireDb(req, res, next) {
  if (!supabase) {
    return res.status(503).json({ error: 'Database not configured. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.' });
  }
  next();
}

async function requireAuth(req, res, next) {
  if (!supabase) return res.status(503).json({ error: 'Database not configured.' });
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required. Please log in with Phone OTP.' });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return res.status(401).json({ error: 'Invalid or expired session.' });
  req.user = data.user;
  next();
}

function requireRole(role) {
  return async (req, res, next) => {
    const { data: profile, error } = await supabase
      .from('profiles').select('role').eq('id', req.user.id).maybeSingle();
    if (error || !profile) return res.status(403).json({ error: 'Complete account setup first.' });
    if (profile.role !== role) return res.status(403).json({ error: `This action is available to ${role} accounts only.` });
    req.profile = profile;
    next();
  };
}

// 0. Root Status
app.get('/', (_req, res) => {
  res.json({ status: 'ok', service: 'rakshaagro-api', health: '/api/health' });
});

// 1. Health Check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'rakshaagro-api',
    db_configured: Boolean(supabase),
    timestamp: new Date().toISOString()
  });
});

// 2. Phone OTP Auth (Supabase Auth)
app.post('/api/auth/send-otp', requireDb, async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: 'Phone number is required (e.g., +919876543210)' });
    const { error } = await supabase.auth.signInWithOtp({ phone });
    if (error) return res.status(400).json({ error: error.message });
    res.json({ sent: true, message: 'OTP sent to your mobile.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to send OTP' });
  }
});

app.post('/api/auth/verify-otp', requireDb, async (req, res) => {
  try {
    const { phone, otp, token, requested_role } = req.body;
    const code = otp || token;
    if (!phone || !code) return res.status(400).json({ error: 'Phone and 6-digit OTP are required' });
    if (requested_role && !['farmer', 'dealer'].includes(requested_role)) {
      return res.status(400).json({ error: 'Role must be farmer or dealer.' });
    }
    const { data, error } = await supabase.auth.verifyOtp({ phone, token: code, type: 'sms' });
    if (error || !data?.session) return res.status(401).json({ error: error?.message || 'Invalid OTP' });

    const { data: existing, error: profileErr } = await supabase
      .from('profiles').select('id, role, full_name, phone')
      .eq('id', data.user.id).maybeSingle();
    if (profileErr) return res.status(500).json({ error: 'Could not load account profile.' });

    // Existing accounts keep their original role; role cannot be switched at login.
    let profile = existing;
    if (!profile) {
      const { data: dealer } = await supabase.from('dealers')
        .select('id, shop_name, kyc_status, form_viii_retail_no, hub_id')
        .eq('auth_user_id', data.user.id).maybeSingle();
      const role = dealer ? 'dealer' : (requested_role || 'farmer');
      const { data: created, error: createErr } = await supabase.from('profiles')
        .insert([{ id: data.user.id, phone: data.user.phone || phone, role }])
        .select('id, role, full_name, phone').single();
      if (createErr) return res.status(500).json({ error: 'Could not create account profile.' });
      profile = created;
    }
    const { data: dealer } = profile.role === 'dealer'
      ? await supabase.from('dealers').select('id, shop_name, kyc_status, form_viii_retail_no, hub_id').eq('auth_user_id', data.user.id).maybeSingle()
      : { data: null };

    res.json({
      access_token: data.session.access_token,
      token: data.session.access_token,
      user: { id: data.user.id, phone: data.user.phone },
      profile,
      role: profile.role,
      dealer: dealer || null
    });
  } catch (err) {
    res.status(500).json({ error: 'OTP verification failed' });
  }
});

// Farmer profile and crop enquiry endpoints (same Supabase project/auth).
app.get('/api/farmer/me', requireAuth, requireRole('farmer'), async (req, res) => {
  const { data, error } = await supabase.from('farmers')
    .select('id, full_name, village, district, state, crops, land_acres')
    .eq('auth_user_id', req.user.id).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ farmer: data || null });
});

app.post('/api/farmer/profile', requireAuth, requireRole('farmer'), async (req, res) => {
  const { full_name, village, district, state, crops, land_acres } = req.body;
  if (!full_name || !village || !district || !state) {
    return res.status(400).json({ error: 'Name, village, district and state are required.' });
  }
  const { data, error } = await supabase.from('farmers').upsert([{
    auth_user_id: req.user.id, phone: req.user.phone, full_name, village, district, state,
    crops: Array.isArray(crops) ? crops : [], land_acres: land_acres == null ? null : Number(land_acres)
  }], { onConflict: 'auth_user_id' }).select().single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json({ farmer: data });
});

app.post('/api/farmer/enquiries', requireAuth, requireRole('farmer'), async (req, res) => {
  const { crop, issue, product_id, notes } = req.body;
  if (!crop || !issue) return res.status(400).json({ error: 'Crop and issue are required.' });
  const { data, error } = await supabase.from('farmer_enquiries').insert([{
    farmer_auth_user_id: req.user.id, crop, issue, product_id: product_id || null, notes: notes || null
  }]).select().single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json({ enquiry: data });
});

// 3. Wholesale Catalog
app.get('/api/catalog', requireDb, async (req, res) => {
  try {
    let query = supabase.from('products').select('*').eq('is_active', true);
    if (req.query.category && req.query.category !== 'All') {
      query = query.eq('category', req.query.category);
    }
    const { data, error } = await query.order('category');
    if (error) return res.status(500).json({ error: error.message });
    res.json({ catalog: data });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load catalog' });
  }
});

// 4. Zero-Nakli Batch & QR Verifier
app.get('/api/verify/:batchCode', requireDb, async (req, res) => {
  try {
    const code = req.params.batchCode.trim().toUpperCase();
    const { data, error } = await supabase
      .from('batches')
      .select('batch_code, gtin, mfg_date, exp_date, nabl_tested, antidote_instructions, qr_official_url, products(name, cibrc_cir_no, category)')
      .eq('batch_code', code)
      .single();

    if (error || !data) {
      return res.status(404).json({ valid: false, batch_code: code, message: 'Unregistered or spurious batch. Do not stock or bill.' });
    }
    res.json({ valid: true, batch: data });
  } catch (err) {
    res.status(500).json({ error: 'QR verification failed' });
  }
});

// 5. Dealer KYC Registration (Auth Protected)
app.post('/api/kyc/register', requireAuth, requireRole('dealer'), async (req, res) => {
  try {
    const { shop_name, owner_name, dealer_type, hub_id, form_viii_retail_no, gstin } = req.body;
    if (!shop_name || !hub_id || !form_viii_retail_no || !gstin) {
      return res.status(400).json({ error: 'Missing required KYC fields' });
    }
    const { data, error } = await supabase
      .from('dealers')
      .upsert([{
        auth_user_id: req.user.id,
        phone: req.user.phone,
        shop_name,
        owner_name,
        dealer_type: dealer_type || 'retailer',
        hub_id,
        form_viii_retail_no,
        gstin,
        kyc_status: 'pending'
      }], { onConflict: 'auth_user_id' })
      .select()
      .single();

    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json({ dealer: data });
  } catch (err) {
    res.status(500).json({ error: 'KYC registration failed' });
  }
});

// 6. Instant Digital Form IX Principal Certificate PDF (Rule 10(4A))
app.post('/api/kyc/form-ix', async (req, res) => {
  try {
    const { shop_name, district, form_viii_retail_no, gstin } = req.body;
    if (!shop_name || !form_viii_retail_no || !gstin) {
      return res.status(400).json({ error: 'shop_name, form_viii_retail_no, and gstin are required' });
    }

    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 420]);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

    page.drawText('FORM IX - PRINCIPAL CERTIFICATE (Rule 10(4A))', { x: 40, y: 375, size: 14, font: fontBold, color: rgb(0.08, 0.27, 0.18) });
    page.drawText('The Insecticides Act, 1968 & The Insecticides Rules, 1971', { x: 40, y: 356, size: 10, font: fontReg, color: rgb(0.32, 0.38, 0.43) });

    const rows = [
      ['Authorized Dealer:', shop_name],
      ['Permitted Territory:', district || 'Karnal, Haryana'],
      ['Retail Form VIII License:', form_viii_retail_no],
      ['Buyer GSTIN (HSN 3808):', gstin],
      ['Authorized Portfolio:', 'CIB&RC Audited Synthetic & Bio-Pesticide SKUs'],
      ['Issued By:', 'RakshaAgro Compliance Desk (Digital Endorsement)']
    ];

    let y = 310;
    for (const [label, val] of rows) {
      page.drawText(label, { x: 40, y, size: 10, font: fontBold });
      page.drawText(String(val), { x: 210, y, size: 10, font: fontReg });
      y -= 26;
    }

    const pdfBytes = await pdfDoc.save();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="FormIX_${form_viii_retail_no.replace(/\W+/g, '_')}.pdf"`);
    res.send(Buffer.from(pdfBytes));
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate Form IX PDF' });
  }
});

// 7. Wholesale Order Creation (Auth Protected + Server-side Pricing)
app.post('/api/orders', requireAuth, requireRole('dealer'), async (req, res) => {
  try {
    const { payment_mode, items } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Non-empty items array required' });
    }

    const { data: dealer, error: dErr } = await supabase
      .from('dealers')
      .select('id, hub_id, kyc_status, form_viii_retail_no')
      .eq('auth_user_id', req.user.id)
      .single();

    if (dErr || !dealer) return res.status(404).json({ error: 'Complete Dealer KYC before ordering' });
    if (dealer.kyc_status !== 'verified') {
      return res.status(403).json({ error: 'Dealer KYC / Form VIII verification pending' });
    }

    const productIds = items.map(i => i.product_id);
    const { data: products, error: pErr } = await supabase
      .from('products')
      .select('id, wholesale_price_inr, is_bio')
      .in('id', productIds);

    if (pErr || !products) return res.status(500).json({ error: 'Failed to fetch product pricing' });

    let gross = 0, bioQty = 0, chemQty = 0;
    const lineItems = [];

    for (const item of items) {
      const prod = products.find(p => p.id === item.product_id);
      const qty = Number(item.qty_cases);
      if (!prod || !Number.isInteger(qty) || qty <= 0) {
        return res.status(400).json({ error: `Invalid SKU or quantity: ${item.product_id}` });
      }
      gross += Number(prod.wholesale_price_inr) * qty;
      if (prod.is_bio) bioQty += qty;
      else chemQty += qty;
      lineItems.push({ product_id: prod.id, qty_cases: qty, unit_price_inr: prod.wholesale_price_inr });
    }

    const mode = payment_mode === 'nbfc_bnpl' ? 'nbfc_bnpl' : 'upi_rtgs';
    const cashDiscount = mode === 'upi_rtgs' ? Math.round(gross * 0.02) : 0;
    const deliveryFee = gross >= 15000 ? 0 : 420;
    const netPayable = gross - cashDiscount + deliveryFee;

    const { data: order, error: oErr } = await supabase
      .from('orders')
      .insert([{
        dealer_id: dealer.id,
        hub_id: dealer.hub_id,
        payment_mode: mode,
        gross_amount_inr: gross,
        cash_discount_inr: cashDiscount,
        delivery_fee_inr: deliveryFee,
        net_payable_inr: netPayable,
        bio_bundle_compliant: bioQty >= 1 && chemQty >= 1,
        status: 'confirmed'
      }])
      .select()
      .single();

    if (oErr) return res.status(500).json({ error: oErr.message });

    const itemsPayload = lineItems.map(li => ({ ...li, order_id: order.id }));
    const { error: oiErr } = await supabase.from('order_items').insert(itemsPayload);
    if (oiErr) return res.status(500).json({ error: oiErr.message });

    res.status(201).json({ order, items: itemsPayload });
  } catch (err) {
    res.status(500).json({ error: 'Order creation failed' });
  }
});

if (process.env.VERCEL !== '1') {
  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => console.log(`RakshaAgro API running on port ${PORT}`));
}

module.exports = app;
