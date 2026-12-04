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
const rawOrigins = (process.env.ALLOWED_ORIGIN || 'https://raksha-agro.vercel.app')
  .split(',')
  .map(o => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (rawOrigins.includes('*') || rawOrigins.includes(origin.replace(/\/+$/, '')) || /^https:\/\/raksha-agro-[a-z0-9-]+-swapna17\.vercel\.app$/.test(origin.replace(/\/+$/, ''))) {
      return cb(null, true);
    }
    return cb(new Error('Not allowed by CORS'));
  }
}));

app.use(express.json({ limit: '1mb' }));
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, max: 200 }));
// OTP endpoints receive tighter IP-based limits to reduce SMS abuse and brute-force attempts.
const otpSendLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 3, standardHeaders: true, legacyHeaders: false });
const otpVerifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false });

const cleanText = (value, maxLength = 120) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength) : '';
const isUuid = value =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const isValidGstin = value =>
  typeof value === 'string' && /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value.toUpperCase());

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
    try {
      const { data: profile, error } = await supabase
        .from('profiles').select('role').eq('id', req.user.id).maybeSingle();
      if (error) return res.status(500).json({ error: 'Could not verify account permissions.' });
      if (!profile) return res.status(403).json({ error: 'Complete account setup first.' });
      if (profile.role !== role) return res.status(403).json({ error: `This action is available to ${role} accounts only.` });
      req.profile = profile;
      next();
    } catch (_err) {
      res.status(500).json({ error: 'Could not verify account permissions.' });
    }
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
app.post('/api/auth/send-otp', otpSendLimiter, requireDb, async (req, res) => {
  try {
    const { phone } = req.body;
    if (typeof phone !== 'string' || !/^\+[1-9]\d{7,14}$/.test(phone.trim())) return res.status(400).json({ error: 'Enter a valid phone number in international format (e.g., +919876543210).' });
    const { error } = await supabase.auth.signInWithOtp({ phone: phone.trim() });
    if (error) return res.status(400).json({ error: error.message });
    res.json({ sent: true, message: 'OTP sent to your mobile.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to send OTP' });
  }
});

app.post('/api/auth/verify-otp', otpVerifyLimiter, requireDb, async (req, res) => {
  try {
    const { phone, otp, token } = req.body;
    const code = otp || token;
    if (typeof phone !== 'string' || !/^\+[1-9]\d{7,14}$/.test(phone.trim()) || typeof code !== 'string' || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'A valid international phone number and 6-digit OTP are required.' });
    const { data, error } = await supabase.auth.verifyOtp({ phone: phone.trim(), token: code, type: 'sms' });
    if (error || !data?.session) return res.status(401).json({ error: error?.message || 'Invalid OTP' });

    const { data: existing, error: profileErr } = await supabase
      .from('profiles').select('id, role, full_name, phone')
      .eq('id', data.user.id).maybeSingle();
    if (profileErr) return res.status(500).json({ error: 'Could not load account profile.' });

    // Roles are provisioned by the trusted backend only. A client cannot self-select Dealer.
    let profile = existing;
    if (!profile) {
      const { data: dealer } = await supabase.from('dealers')
        .select('id').eq('auth_user_id', data.user.id).maybeSingle();
      const role = dealer ? 'dealer' : 'farmer';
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

// Active fulfillment hubs are safe to expose for application routing.
app.get('/api/hubs', requireDb, async (_req, res) => {
  const { data, error } = await supabase.from('hubs')
    .select('id, name, district, state').eq('is_active', true).order('name');
  if (error) return res.status(500).json({ error: 'Could not load active hubs.' });
  res.json({ hubs: data || [] });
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
    let query = supabase.from('products').select('id, name, category, is_bio, target_pests, pack_size, cibrc_cir_no, wholesale_price_inr, dealer_margin_pct').eq('is_active', true);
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
      return res.status(404).json({ valid: false, batch_code: code, message: 'No matching batch record was found. Check the code and contact the supplier or relevant authority for confirmation.' });
    }
    res.json({ valid: true, batch: data });
  } catch (err) {
    res.status(500).json({ error: 'QR verification failed' });
  }
});

// 5. Dealer KYC Registration (Auth Protected)
app.post('/api/kyc/register', requireAuth, requireRole('dealer'), async (req, res) => {
  try {
    // Dealer identity is created from the approved application. A dealer must not
    // overwrite legal identity fields or reset their own KYC status via this route.
    const { data: dealer, error } = await supabase.from('dealers')
      .select('id, shop_name, owner_name, dealer_type, hub_id, form_viii_retail_no, gstin, kyc_status')
      .eq('auth_user_id', req.user.id).maybeSingle();
    if (error || !dealer) return res.status(404).json({ error: 'Approved dealer registration not found.' });

    const { shop_name, owner_name, dealer_type, hub_id, form_viii_retail_no, gstin } = req.body;
    const matches = cleanText(shop_name) === dealer.shop_name &&
      cleanText(owner_name) === dealer.owner_name &&
      (dealer_type || 'retailer') === dealer.dealer_type &&
      hub_id === dealer.hub_id &&
      cleanText(form_viii_retail_no) === dealer.form_viii_retail_no &&
      (typeof gstin === 'string' ? gstin.trim().toUpperCase() : '') === dealer.gstin;
    if (!matches) return res.status(409).json({ error: 'Dealer legal details are locked to the approved application. Contact RakshaAgro support for corrections.' });

    res.json({ dealer });
  } catch (_err) {
    res.status(500).json({ error: 'Could not load dealer KYC status.' });
  }
});
app.post('/api/dealer/applications', requireAuth, requireRole('farmer'), async (req, res) => {
  try {
    const rawShopName = typeof req.body.shop_name === 'string' ? req.body.shop_name.trim().replace(/\s+/g, ' ') : '';
    const rawOwnerName = typeof req.body.owner_name === 'string' ? req.body.owner_name.trim().replace(/\s+/g, ' ') : '';
    const shop_name = cleanText(rawShopName);
    const owner_name = cleanText(rawOwnerName);
    const dealer_type = req.body.dealer_type || 'retailer';
    const hub_id = req.body.hub_id;
    const form_viii_retail_no = cleanText(req.body.form_viii_retail_no, 80);
    const gstin = typeof req.body.gstin === 'string' ? req.body.gstin.trim().toUpperCase() : '';

    if (!shop_name || rawShopName.length > 120 || shop_name.length < 3 || !owner_name || rawOwnerName.length > 120 || owner_name.length < 2 || !isUuid(hub_id) || !/^[A-Z0-9/\\-]{5,32}$/.test(form_viii_retail_no) || !isValidGstin(gstin)) {
      return res.status(400).json({ error: 'Enter valid shop and owner names, an active hub, Form VIII license number and 15-character GSTIN.' });
    }
    if (!['retailer', 'fpo'].includes(dealer_type)) {
      return res.status(400).json({ error: 'Dealer type must be retailer or fpo.' });
    }
    const { data: hub, error: hubError } = await supabase.from('hubs')
      .select('id').eq('id', hub_id).eq('is_active', true).maybeSingle();
    if (hubError || !hub) return res.status(400).json({ error: 'Select an active fulfillment hub.' });

    const { data: existing, error: existingError } = await supabase.from('dealer_applications')
      .select('id, status').eq('auth_user_id', req.user.id)
      .in('status', ['pending', 'approved']).maybeSingle();
    if (existingError) return res.status(500).json({ error: 'Could not verify existing applications.' });
    if (existing) return res.status(409).json({ error: 'A dealer application is already pending or approved.', application: existing });

    const { data, error } = await supabase.from('dealer_applications').insert([{
      auth_user_id: req.user.id, phone: req.user.phone, shop_name, owner_name,
      dealer_type, hub_id, form_viii_retail_no, gstin, status: 'pending'
    }]).select('id, status, created_at').single();
    if (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'A dealer application is already pending or approved.' });
      return res.status(400).json({ error: 'Could not save dealer application.' });
    }
    res.status(201).json({ application: data });
  } catch (_err) {
    res.status(500).json({ error: 'Could not submit dealer application.' });
  }
});

// Return the current farmer's most recent dealer application.
app.get('/api/dealer/applications/me', requireAuth, requireRole('farmer'), async (req, res) => {
  try {
    const { data, error } = await supabase.from('dealer_applications')
      .select('id, status, shop_name, created_at')
      .eq('auth_user_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return res.status(500).json({ error: 'Could not load dealer application status.' });
    res.json({ application: data || null });
  } catch (_err) {
    res.status(500).json({ error: 'Could not load dealer application status.' });
  }
});

app.post('/api/admin/dealer-applications/:applicationId/approve', requireDb, async (req, res) => {
  try {
    const expected = process.env.DEALER_APPROVAL_SECRET;
    const supplied = req.get('x-admin-approval-key') || '';
    if (!expected || supplied.length !== expected.length || !require('crypto').timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
      return res.status(401).json({ error: 'Admin authorization required.' });
    }
    const applicationId = req.params.applicationId;
    if (!isUuid(applicationId)) return res.status(400).json({ error: 'A valid application ID is required.' });

    // Apply dealer-approval-transaction-migration.sql before using this endpoint.
    const { data, error } = await supabase.rpc('approve_dealer_application', {
      p_application_id: applicationId
    });
    if (error) {
      if (error.code === 'P0002') return res.status(404).json({ error: 'Pending dealer application not found.' });
      if (error.code === 'P0001') return res.status(409).json({ error: error.message });
      if (error.code === '42883') return res.status(503).json({ error: 'Dealer approval transaction is not installed. Apply the backend migration first.' });
      return res.status(500).json({ error: 'Dealer approval could not be completed.' });
    }
    res.json({ approved: true, dealer: data });
  } catch (_err) {
    res.status(500).json({ error: 'Dealer approval failed.' });
  }
});

// 6. Instant Digital Form IX Principal Certificate PDF (Rule 10(4A))
app.post('/api/kyc/form-ix', requireAuth, requireRole('dealer'), async (req, res) => {
  try {
    const { data: dealer, error: dealerError } = await supabase
      .from('dealers')
      .select('shop_name, hub_id, form_viii_retail_no, gstin, kyc_status')
      .eq('auth_user_id', req.user.id)
      .maybeSingle();
    if (dealerError || !dealer) return res.status(404).json({ error: 'Dealer registration not found.' });
    if (dealer.kyc_status !== 'verified') {
      return res.status(403).json({ error: 'Form IX is available only after dealer KYC is verified.' });
    }
    const { data: hub, error: hubError } = await supabase.from('hubs')
      .select('district, state').eq('id', dealer.hub_id).maybeSingle();
    if (hubError || !hub) return res.status(500).json({ error: 'Dealer fulfillment territory could not be verified.' });

    const { shop_name, district, form_viii_retail_no, gstin } = req.body;
    if (shop_name !== dealer.shop_name || form_viii_retail_no !== dealer.form_viii_retail_no || gstin !== dealer.gstin) {
      return res.status(403).json({ error: 'Submitted details must match the verified dealer record.' });
    }

    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 420]);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

    page.drawText('FORM IX - DRAFT PREVIEW ONLY (Rule 10(4A))', { x: 40, y: 375, size: 14, font: fontBold, color: rgb(0.65, 0.12, 0.12) });
    page.drawText('NOT AN OFFICIAL CERTIFICATE — NOT ISSUED BY A LICENSING AUTHORITY', { x: 40, y: 338, size: 9, font: fontBold, color: rgb(0.65, 0.12, 0.12) });
    page.drawText('The Insecticides Act, 1968 & The Insecticides Rules, 1971', { x: 40, y: 356, size: 10, font: fontReg, color: rgb(0.32, 0.38, 0.43) });

    const rows = [
      ['Authorized Dealer:', shop_name],
      ['Permitted Territory:', [hub.district, hub.state].filter(Boolean).join(', ')],
      ['Retail Form VIII License:', form_viii_retail_no],
      ['Buyer GSTIN (HSN 3808):', gstin],
      ['Authorized Portfolio:', 'CIB&RC Audited Synthetic & Bio-Pesticide SKUs'],
      ['Document Status:', 'Draft preview only — authority issuance required']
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

// 7. Wholesale Order Creation (atomic + idempotent; payment remains pending until settlement)
app.post('/api/orders', requireAuth, requireRole('dealer'), async (req, res) => {
  try {
    const { payment_mode, items } = req.body;
    const idempotencyKey = req.get('Idempotency-Key');
    if (typeof idempotencyKey !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      return res.status(400).json({ error: 'A valid Idempotency-Key UUID is required.' });
    }
    if (!['upi_rtgs', 'nbfc_bnpl'].includes(payment_mode)) {
      return res.status(400).json({ error: 'Select a supported payment mode.' });
    }
    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      return res.status(400).json({ error: 'Provide between 1 and 50 order items.' });
    }
    const seenProductIds = new Set();
    for (const item of items) {
      if (!item || typeof item.product_id !== 'string' || !/^[A-Z0-9-]{2,32}$/i.test(item.product_id) || seenProductIds.has(item.product_id) ||
          !Number.isInteger(Number(item.qty_cases)) || Number(item.qty_cases) < 1 || Number(item.qty_cases) > 500) {
        return res.status(400).json({ error: 'Each product must have a unique valid ID and a quantity between 1 and 500 cases.' });
      }
      seenProductIds.add(item.product_id);
    }

    const { data: dealer, error: dealerError } = await supabase.from('dealers')
      .select('id, hub_id, kyc_status').eq('auth_user_id', req.user.id).single();
    if (dealerError || !dealer) return res.status(404).json({ error: 'Complete Dealer KYC before ordering.' });
    if (dealer.kyc_status !== 'verified') return res.status(403).json({ error: 'Dealer KYC / Form VIII verification pending.' });

    const productIds = items.map(item => item.product_id);
    const { data: products, error: productError } = await supabase.from('products')
      .select('id, wholesale_price_inr, is_bio').in('id', productIds).eq('is_active', true);
    if (productError || !products || products.length !== productIds.length) {
      return res.status(400).json({ error: 'One or more SKUs are unavailable.' });
    }

    let gross = 0, bioQty = 0, chemQty = 0;
    const lineItems = [];
    for (const item of items) {
      const product = products.find(row => row.id === item.product_id);
      const qty = Number(item.qty_cases);
      const unitPrice = Number(product.wholesale_price_inr);
      if (!product || !Number.isSafeInteger(unitPrice) || unitPrice < 0) {
        return res.status(400).json({ error: 'Invalid product pricing.' });
      }
      gross += unitPrice * qty;
      if (!Number.isSafeInteger(gross)) return res.status(400).json({ error: 'Order total is too large.' });
      if (product.is_bio) bioQty += qty; else chemQty += qty;
      lineItems.push({ product_id: product.id, qty_cases: qty, unit_price_inr: unitPrice });
    }
    // Blueprint promotion: first trial order of ₹15,000+ receives an
    // additional 2% cash discount and free 48-hour doorstep delivery.
    // Standard UPI/RTGS advance discount remains 2%; BNPL has no cash discount.
    const standardCashDiscount = payment_mode === 'upi_rtgs' ? Math.round(gross * 0.02) : 0;
    const { count: priorOrderCount, error: orderCountError } = await supabase
      .from('orders').select('id', { count: 'exact', head: true }).eq('dealer_id', dealer.id);
    if (orderCountError) return res.status(500).json({ error: 'Trial-order eligibility could not be verified.' });
    const qualifiesTrialOffer = Number(priorOrderCount || 0) === 0 && gross >= 15000;
    const trialCashDiscount = qualifiesTrialOffer && payment_mode === 'upi_rtgs'
      ? Math.round(gross * 0.02) : 0;
    const cashDiscount = standardCashDiscount + trialCashDiscount;
    // Apply free 48-hour delivery to the qualifying first trial order.
    // For non-trial orders, retain the website's existing below-threshold fee
    // until a separate standard delivery tariff is approved.
    const deliveryFee = qualifiesTrialOffer || gross >= 15000 ? 0 : 420;
    const netPayable = gross - cashDiscount + deliveryFee;

    // The SQL RPC inserts order + items in one transaction and returns the
    // original order for retries using the same dealer-scoped idempotency key.
    const { data, error } = await supabase.rpc('create_dealer_order', {
      p_dealer_id: dealer.id,
      p_hub_id: dealer.hub_id,
      p_payment_mode: payment_mode,
      p_gross_amount_inr: gross,
      p_cash_discount_inr: cashDiscount,
      p_delivery_fee_inr: deliveryFee,
      p_net_payable_inr: netPayable,
      p_bio_bundle_compliant: bioQty >= 1 && chemQty >= 1,
      p_idempotency_key: idempotencyKey,
      p_items: lineItems
    });
    if (error) {
      if (error.code === '42883') return res.status(503).json({ error: 'Order transaction migration is not installed. Apply create-order-transaction-migration.sql first.' });
      if (error.code === '23505') return res.status(409).json({ error: 'This order request conflicts with an existing idempotency key.' });
      return res.status(500).json({ error: 'Order could not be saved.' });
    }
    const result = data || {};
    res.status(result.replayed ? 200 : 201).json({
      order: result.order,
      items: result.items || [],
      replayed: Boolean(result.replayed),
      promotion: { trial_offer_applied: qualifiesTrialOffer, extra_cash_discount_inr: trialCashDiscount, free_48h_delivery: qualifiesTrialOffer },
      message: 'Order created and awaiting payment settlement.'
    });
  } catch (_err) {
    res.status(500).json({ error: 'Order creation failed.' });
  }
});

if (process.env.VERCEL !== '1') {
  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => console.log(`RakshaAgro API running on port ${PORT}`));
}

module.exports = app;
