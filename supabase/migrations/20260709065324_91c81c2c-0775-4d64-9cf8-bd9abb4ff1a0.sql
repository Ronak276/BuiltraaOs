CREATE POLICY "Invited users can view their pending invites"
ON public.company_members
FOR SELECT
TO authenticated
USING (
  status = 'pending'
  AND user_id IS NULL
  AND lower(email) = lower((SELECT auth.jwt() ->> 'email'))
);