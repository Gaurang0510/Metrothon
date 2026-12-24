-- Existing databases only seed when lanes is empty. Add missing pilot locations
-- without overwriting any edits or inventing a recent Captain report.
INSERT INTO public.lanes (
  id, name, local_name, area, landmark, coordinates, center,
  capacity_2w, capacity_4w, walk_minutes, rule, even_rule_text, odd_rule_text,
  even_rule_mr, odd_rule_mr, captain_status, last_reported_at, sort_order,
  fee_type, fee_note, fee_verified
) VALUES
  (
    'sitabuldi-free-annex', 'Sitabuldi Temple Side Pocket', 'सीताबर्डी मंदिर बाजू पॉकेट', 'Sitabuldi', 'Behind Variety Square bus stop (placeholder)',
    '[[21.1446,79.0872],[21.1448,79.0876],[21.145,79.088]]', '[21.1448,79.0876]', 14, 6, 3, 'all_days',
    'Open public curb parking', 'Open public curb parking', 'सार्वजनिक मोफत पार्किंग', 'सार्वजनिक मोफत पार्किंग',
    'EMPTY', 0, 3, 'free', 'Needs on-site check', 'false'
  ),
  (
    'dharampeth-free-park', 'Dharampeth Garden Curb', 'धरमपेठ गार्डन कड', 'Dharampeth', 'Near Shankar Nagar garden corner (placeholder)',
    '[[21.143,79.0589],[21.1431,79.0593],[21.1432,79.0597]]', '[21.1431,79.0593]', 16, 8, 4, 'all_days',
    'Open public curb parking', 'Open public curb parking', 'सार्वजनिक मोफत पार्किंग', 'सार्वजनिक मोफत पार्किंग',
    'EMPTY', 0, 7, 'free', 'Needs on-site check', 'false'
  ),
  (
    'sadar-free-bazaar', 'Sadar Liberty Ground Side', 'सदर लिबर्टी ग्राउंड बाजू', 'Sadar', 'Beside Liberty Cinema side lane (placeholder)',
    '[[21.1601,79.0809],[21.1602,79.0813],[21.1604,79.0817]]', '[21.1602,79.0813]', 18, 10, 3, 'all_days',
    'Open public curb parking', 'Open public curb parking', 'सार्वजनिक मोफत पार्किंग', 'सार्वजनिक मोफत पार्किंग',
    'EMPTY', 0, 10, 'free', 'Needs on-site check', 'false'
  ),
  (
    'sitabuldi-paid-demo', 'Metro Link Lane', 'मेट्रो लिंक लेन', 'Sitabuldi', 'Near Variety Square',
    '[[21.147,79.0857],[21.1472,79.0861],[21.1474,79.0865]]', '[21.1472,79.0861]', 24, 10, 4, 'all_days',
    'Paid parking on both sides', 'Paid parking on both sides', 'दोन्ही बाजूंना सशुल्क पार्किंग', 'दोन्ही बाजूंना सशुल्क पार्किंग',
    'EMPTY', 0, 11, 'paid', '[Sample data] Demo payment only', 'false'
  ),
  (
    'dharampeth-paid-demo', 'Market Square Lane', 'बाजार चौक लेन', 'Dharampeth', 'Near Zenda Chowk',
    '[[21.1433,79.0577],[21.1436,79.0579],[21.1439,79.0581]]', '[21.1436,79.0579]', 24, 10, 4, 'all_days',
    'Paid parking on both sides', 'Paid parking on both sides', 'दोन्ही बाजूंना सशुल्क पार्किंग', 'दोन्ही बाजूंना सशुल्क पार्किंग',
    'EMPTY', 0, 12, 'paid', '[Sample data] Demo payment only', 'false'
  ),
  (
    'sadar-paid-demo', 'Cantonment Link Lane', 'कॅन्टोन्मेंट लिंक लेन', 'Sadar', 'Near Residency Road',
    '[[21.1615,79.0783],[21.1618,79.0785],[21.1621,79.0787]]', '[21.1618,79.0785]', 24, 10, 4, 'all_days',
    'Paid parking on both sides', 'Paid parking on both sides', 'दोन्ही बाजूंना सशुल्क पार्किंग', 'दोन्ही बाजूंना सशुल्क पार्किंग',
    'EMPTY', 0, 13, 'paid', '[Sample data] Demo payment only', 'false'
  )
ON CONFLICT (id) DO NOTHING;
