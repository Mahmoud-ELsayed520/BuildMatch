-- Bind verification metadata to the contractor-owned Storage folder so a
-- contractor cannot associate another user's private file with their review.
DROP POLICY IF EXISTS verification_docs_insert_policy
  ON public.verification_documents;
CREATE POLICY verification_docs_insert_policy
  ON public.verification_documents FOR INSERT
  WITH CHECK (
    contractor_id = auth.uid()
    AND verification_status = 'pending'
    AND file_path ~ ('^' || contractor_id::text || '/[A-Za-z0-9._-]+$')
  );
