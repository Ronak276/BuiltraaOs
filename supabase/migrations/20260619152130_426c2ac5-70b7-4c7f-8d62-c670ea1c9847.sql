CREATE POLICY "Estimate files: owner update"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'estimate-files' AND owner = auth.uid())
WITH CHECK (bucket_id = 'estimate-files' AND owner = auth.uid());