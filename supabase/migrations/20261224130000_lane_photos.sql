-- Add lane photos and Street View URL columns to public.lanes
ALTER TABLE public.lanes
  ADD COLUMN IF NOT EXISTS photo_urls text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS photo_captions jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS street_view_url text;

-- Create public-read storage bucket for lane photos (writes only via service_role / backend)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'lane-photos',
  'lane-photos',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read access for lane-photos; no public write policies (service_role bypasses RLS)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public read lane-photos'
  ) THEN
    CREATE POLICY "Public read lane-photos"
      ON storage.objects FOR SELECT
      USING (bucket_id = 'lane-photos');
  END IF;
END $$;
