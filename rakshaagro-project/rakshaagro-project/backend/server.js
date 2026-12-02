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
    const { phone, otp, token } = req.body;
    const code = otp || token;
    if (!phone || !code) return res.status(400).json({ error: 'Phone and 6-digit OTP are required' });
    const { data, error } = await supabase.auth.verifyOtp({ phone, token: code, type: 'sms' });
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

// Dealer applications are separate from farmer sign-up. Only an admin-approved application
// receives a dealer profile and dealer row; KYC remains pending until separately verified.
app.get('/api/dealer/applications/me', requireAuth, requireRole('farmer'), async (req, res) => {
  const { data, error } = await supabase.from('dealer_applications')
    .select('id, shop_name, status, created_at, reviewed_at')
    .eq('auth_user_id', req.user.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not load application status.' });
  res.json({ application: data || null });
});

app.post('/api/dealer/applications', requireAuth, requireRole('farmer'), async (req, res) => {
  try {
    const { shop_name, owner_name, dealer_type, hub_id, form_viii_retail_no, gstin } = req.body;
    if (!shop_name || !owner_name || !hub_id || !form_viii_retail_no || !gstin) {
      return res.status(400).json({ error: 'Shop, owner, hub, Form VIII license and GSTIN are required.' });
    }
    if (!['retailer', 'fpo'].includes(dealer_type || 'retailer')) {
      return res.status(400).json({ error: 'Dealer type must be retailer or fpo.' });
    }
    const { data: existing } = await supabase.from('dealer_applications')
      .select('id, status').eq('auth_user_id', req.user.id)
      .in('status', ['pending', 'approved']).maybeSingle();
    if (existing) return res.status(409).json({ error: 'A dealer application is already pending or approved.', application: existing });

    const { data, error } = await supabase.from('dealer_applications').insert([{
      auth_user_id: req.user.id, phone: req.user.phone, shop_name, owner_name,
      dealer_type: dealer_type || 'retailer', hub_id, form_viii_retail_no, gstin, status: 'pending'
    }]).select('id, status, created_at').single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json({ application: data });
  } catch (_err) {
    res.status(500).json({ error: 'Could not submit dealer application.' });
  }
});

app.post('/api/admin/dealer-applications/:applicationId/approve', requireDb, async (req, res) => {
  try {
    const expected = process.env.DEALER_APPROVAL_SECRET;
    if (!expected || req.get('x-admin-approval-key') !== expected) {
      return res.status(401).json({ error: 'Admin authorization required.' });
    }
    const { data: application, error: appError } = await supabase.from('dealer_applications')
      .select('*').eq('id', req.params.applicationId).eq('status', 'pending').maybeSingle();
    if (appError || !application) return res.status(404).json({ error: 'Pending dealer application not found.' });

    const { data: profile, error: profileError } = await supabase.from('profiles')
      .select('id, role').eq('id', application.auth_user_id).single();
    if (profileError || !profile || profile.role !== 'farmer') {
      return res.status(409).json({ error: 'Applicant profile is not eligible for dealer approval.' });
    }

    const { data: dealer, error: dealerError } = await supabase.from('dealers').insert([{
      auth_user_id: application.auth_user_id, phone: application.phone,
      shop_name: application.shop_name, owner_name: application.owner_name,
      dealer_type: application.dealer_type, hub_id: application.hub_id,
      form_viii_retail_no: application.form_viii_retail_no, gstin: application.gstin,
      kyc_status: 'pending'
    }]).select('id, shop_name, kyc_status').single();
    if (dealerError) return res.status(400).json({ error: dealerError.message });

    const { error: roleError } = await supabase.from('profiles')
      .update({ role: 'dealer' }).eq('id', application.auth_user_id);
    if (roleError) {
      await supabase.from('dealers').delete().eq('id', dealer.id);
      return res.status(500).json({ error: 'Could not activate dealer role.' });
    }
    const { error: updateError } = await supabase.from('dealer_applications')
      .update({ status: 'approved', reviewed_at: new Date().toISOString() }).eq('id', application.id);
    if (updateError) return res.status(500).json({ error: 'Dealer activated but application status update failed; reconcile manually.' });
    res.json({ approved: true, dealer });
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

    const { shop_name, district, form_viii_retail_no, gstin } = req.body;
    if (shop_name !== dealer.shop_name || form_viii_retail_no !== dealer.form_viii_retail_no || gstin !== dealer.gstin) {
      return res.status(403).json({ error: 'Submitted details must match the verified dealer record.' });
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
