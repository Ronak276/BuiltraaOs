
CREATE POLICY "Estimate files: owner read"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'estimate-files' AND owner = auth.uid());

CREATE POLICY "Estimate files: owner insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'estimate-files' AND owner = auth.uid());

CREATE POLICY "Estimate files: owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'estimate-files' AND owner = auth.uid());
