-- RakshaAgro Pilot Seed Data (Haryana-Punjab GT Road Belt)
-- Run this in Supabase SQL Editor AFTER running schema.sql

INSERT INTO hubs (id, name, district, state, form_viii_wholesale_no, technical_officer_name)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  'Karnal GT Road Depot',
  'Karnal',
  'Haryana',
  'HR/KNL/WHL/2025/0101',
  'Dr. Rajesh Sharma (B.Sc. Agri)'
) ON CONFLICT (form_viii_wholesale_no) DO NOTHING;

INSERT INTO dealers (id, shop_name, owner_name, phone, dealer_type, hub_id, form_viii_retail_no, gstin, kyc_status, nbfc_partner, nbfc_credit_limit_inr)
VALUES (
  '22222222-2222-2222-2222-222222222222',
  'Kisan Seva Kendra',
  'Ramesh Kumar',
  '+919876543210',
  'retailer',
  '11111111-1111-1111-1111-111111111111',
  'HR/KNL/PEST/2025/0418',
  '06AABCK1234F1Z5',
  'verified',
  'Samunnati',
  150000.00
) ON CONFLICT (form_viii_retail_no) DO NOTHING;

INSERT INTO products (id, name, category, is_bio, target_pests, pack_size, cibrc_cir_no, wholesale_price_inr, dealer_margin_pct) VALUES
  ('CLR-185', 'Chlorantraniliprole 18.5% SC', 'Insecticides', false, 'Bollworm, Stem Borer', '10 × 150 ml', 'CIR-9(4)-2025-8841', 9600, 12.0),
  ('EMB-005', 'Emamectin Benzoate 5% SG', 'Insecticides', false, 'Fall Armyworm, Pod Borer', '20 × 250 g', 'CIR-9(4)-2025-4412', 7200, 14.0),
  ('THM-025', 'Thiamethoxam 25% WG', 'Insecticides', false, 'Brown Planthopper (BPH)', '20 × 250 g', 'CIR-9(3)-2024-7109', 6400, 10.0),
  ('BSP-010', 'Bispyribac Sodium 10% SC', 'Herbicides', false, 'Post-emergence Paddy Weeds', '20 × 200 ml', 'CIR-9(4)-2025-3320', 8400, 15.0),
  ('PND-030', 'Pendimethalin 30% EC', 'Herbicides', false, 'Pre-emergence Wheat/Soybean', '10 × 1 L', 'CIR-9(4)-2024-9180', 5800, 11.0),
  ('CLD-015', 'Clodinafop-Propargyl 15% WP', 'Herbicides', false, 'Phalaris Minor (Wheat)', '25 × 160 g', 'CIR-9(4)-2025-5501', 6200, 16.0),
  ('AZX-023', 'Azoxystrobin 23% SC', 'Fungicides', false, 'Blast, Sheath Blight', '10 × 500 ml', 'CIR-9(4)-2025-6012', 11200, 16.0),
  ('TBC-025', 'Tebuconazole 25.9% EC', 'Fungicides', false, 'Yellow Rust, Mildew', '10 × 500 ml', 'CIR-9(4)-2024-2287', 7800, 14.0),
  ('CBM-075', 'Carbendazim 12% + Mancozeb 63%', 'Fungicides', false, 'Broad-spectrum Leaf Blight', '20 × 500 g', 'CIR-9(4)-2025-1904', 5400, 13.0),
  ('NEM-150', 'Neem Oil (Azadirachtin 1500 ppm)', 'Bio-Pesticides & PGRs', true, 'Whitefly, Sucking Pests (Bio)', '10 × 1 L', 'CIR-9(3B)-2025-1102', 4800, 28.0),
  ('TRC-001', 'Trichoderma Viride 1.5% WP', 'Bio-Pesticides & PGRs', true, 'Soil-borne Wilt & Root Rot', '20 × 1 kg', 'CIR-9(3B)-2025-7740', 3600, 32.0),
  ('GBA-001', 'Gibberellic Acid 0.001% L + Humic', 'Bio-Pesticides & PGRs', true, 'Yield & Growth Booster', '20 × 500 ml', 'CIR-9(4)-2025-8831', 5200, 34.0)
ON CONFLICT (id) DO NOTHING;

INSERT INTO batches (batch_code, product_id, hub_id, gtin, mfg_date, exp_date, nabl_tested, antidote_instructions, qr_official_url, stock_cases) VALUES
  ('RA-CLR-2026-884', 'CLR-185', '11111111-1111-1111-1111-111111111111', '8904123400884', '2026-10-01', '2028-09-30', true, 'No specific antidote; treat symptomatically. Wash skin with soap & water.', 'https://rakshaagro.in/verify/RA-CLR-2026-884', 120),
  ('RA-AZX-2026-319', 'AZX-023', '11111111-1111-1111-1111-111111111111', '8904123400319', '2026-09-01', '2028-08-31', true, 'Symptomatic & supportive care. Avoid inducing vomiting.', 'https://rakshaagro.in/verify/RA-AZX-2026-319', 85),
  ('RA-NEEM-2026-102', 'NEM-150', '11111111-1111-1111-1111-111111111111', '8904123400102', '2026-11-01', '2028-10-31', true, 'Non-toxic botanical; rinse eyes/skin with clean water if irritated.', 'https://rakshaagro.in/verify/RA-NEEM-2026-102', 200)
ON CONFLICT (batch_code) DO NOTHING;
