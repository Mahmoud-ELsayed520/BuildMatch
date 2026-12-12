-- Keep package DML and proposal editing within the pre-selection lifecycle.

DROP POLICY IF EXISTS packages_insert_policy ON public.project_packages;
CREATE POLICY packages_insert_policy
  ON public.project_packages FOR INSERT
  WITH CHECK (
    status = 'draft'
    AND assigned_contractor_id IS NULL
    AND assigned_proposal_id IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.projects AS project
      WHERE project.id = project_packages.project_id
        AND project.owner_id = auth.uid()
        AND project.status = 'draft'
    )
  );

DROP POLICY IF EXISTS packages_update_policy ON public.project_packages;
CREATE POLICY packages_update_policy
  ON public.project_packages FOR UPDATE
  USING (
    status = 'draft'
    AND EXISTS (
      SELECT 1
      FROM public.projects AS project
      WHERE project.id = project_packages.project_id
        AND project.owner_id = auth.uid()
        AND project.status = 'draft'
    )
  )
  WITH CHECK (
    status = 'draft'
    AND assigned_contractor_id IS NULL
    AND assigned_proposal_id IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.projects AS project
      WHERE project.id = project_packages.project_id
        AND project.owner_id = auth.uid()
        AND project.status = 'draft'
    )
  );

DROP POLICY IF EXISTS proposals_update_policy ON public.proposals;
CREATE POLICY proposals_update_policy
  ON public.proposals FOR UPDATE
  USING (
    contractor_id = auth.uid()
    AND status IN ('draft', 'submitted')
    AND EXISTS (
      SELECT 1
      FROM public.project_packages AS package
      JOIN public.projects AS project ON project.id = package.project_id
      WHERE package.id = proposals.package_id
        AND package.status IN ('open', 'under_review')
        AND project.status IN ('open_for_proposals', 'under_review')
    )
  )
  WITH CHECK (
    contractor_id = auth.uid()
    AND status IN ('draft', 'submitted')
    AND EXISTS (
      SELECT 1
      FROM public.project_packages AS package
      JOIN public.projects AS project ON project.id = package.project_id
      WHERE package.id = proposals.package_id
        AND package.status IN ('open', 'under_review')
        AND project.status IN ('open_for_proposals', 'under_review')
    )
  );
