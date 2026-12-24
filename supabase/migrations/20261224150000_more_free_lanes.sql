-- Two additional free sample lanes in each pilot area. Keep existing lane edits intact.
INSERT INTO public.lanes (
  id, name, local_name, area, landmark, coordinates, center,
  capacity_2w, capacity_4w, walk_minutes, rule, even_rule_text, odd_rule_text,
  even_rule_mr, odd_rule_mr, captain_status, last_reported_at, sort_order,
  fee_type, fee_note, fee_verified
) VALUES
  (
    'sitabuldi-free-manas', 'Manas Square Side Lane', 'मानस चौक बाजूची लेन', 'Sitabuldi', 'West of Manas Chowk',
    '[[21.14597,79.08558],[21.14592,79.08594],[21.14587,79.0863]]', '[21.14592,79.08594]', 16, 7, 4, 'all_days',
    'Free parking on all days', 'Free parking on all days', 'सर्व दिवस मोफत पार्किंग', 'सर्व दिवस मोफत पार्किंग',
    'EMPTY', 0, 14, 'free', '[Sample data] Check local signs', false
  ),
  (
    'sitabuldi-free-cotton', 'Cotton Market East Lane', 'कॉटन मार्केट पूर्व लेन', 'Sitabuldi', 'East of Ghat Road',
    '[[21.14355,79.08985],[21.1439,79.0899],[21.14425,79.08995]]', '[21.1439,79.0899]', 20, 8, 4, 'all_days',
    'Free parking on all days', 'Free parking on all days', 'सर्व दिवस मोफत पार्किंग', 'सर्व दिवस मोफत पार्किंग',
    'EMPTY', 0, 15, 'free', '[Sample data] Check local signs', false
  ),
  (
    'dharampeth-free-canal', 'Canal Garden Lane', 'कालवा उद्यान लेन', 'Dharampeth', 'North of Canal Road',
    '[[21.14497,79.05949],[21.14494,79.0598],[21.14492,79.06011]]', '[21.14494,79.0598]', 12, 5, 4, 'all_days',
    'Free parking on all days', 'Free parking on all days', 'सर्व दिवस मोफत पार्किंग', 'सर्व दिवस मोफत पार्किंग',
    'EMPTY', 0, 16, 'free', '[Sample data] Check local signs', false
  ),
  (
    'dharampeth-free-sudama', 'Sudama West Lane', 'सुदामा पश्चिम लेन', 'Dharampeth', 'West of Sudama Talkies',
    '[[21.14183,79.05724],[21.14174,79.05764],[21.14166,79.05804]]', '[21.14174,79.05764]', 18, 9, 4, 'all_days',
    'Free parking on all days', 'Free parking on all days', 'सर्व दिवस मोफत पार्किंग', 'सर्व दिवस मोफत पार्किंग',
    'EMPTY', 0, 17, 'free', '[Sample data] Check local signs', false
  ),
  (
    'sadar-free-gaddi', 'Gaddi Godam Link Lane', 'गड्डी गोदाम जोड लेन', 'Sadar', 'West of Gaddi Godam Square',
    '[[21.16185,79.08188],[21.1622,79.0819],[21.16255,79.08192]]', '[21.1622,79.0819]', 14, 6, 4, 'all_days',
    'Free parking on all days', 'Free parking on all days', 'सर्व दिवस मोफत पार्किंग', 'सर्व दिवस मोफत पार्किंग',
    'EMPTY', 0, 18, 'free', '[Sample data] Check local signs', false
  ),
  (
    'sadar-free-mount', 'Mount Road East Lane', 'माउंट रोड पूर्व लेन', 'Sadar', 'East of Smriti Square',
    '[[21.15843,79.08397],[21.1588,79.0839],[21.15917,79.08383]]', '[21.1588,79.0839]', 22, 8, 4, 'all_days',
    'Free parking on all days', 'Free parking on all days', 'सर्व दिवस मोफत पार्किंग', 'सर्व दिवस मोफत पार्किंग',
    'EMPTY', 0, 19, 'free', '[Sample data] Check local signs', false
  )
ON CONFLICT (id) DO NOTHING;
