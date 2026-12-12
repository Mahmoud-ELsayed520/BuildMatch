import { projectService } from '../../services/api/projectService';
import { packageService } from '../../services/api/packageService';
import { proposalService } from '../../services/api/proposalService';
import { executionService } from '../../services/api/executionService';

const executionStatuses = ['assigned', 'in_progress', 'pending_handover', 'completed'];

async function getProjectsWithPackages() {
  const projects = await projectService.getMyProjects();

  return Promise.all(
    projects.map(async (project) => {
      const packages = await packageService.getPackagesByProject(project.id)
        .catch(() => []);
      return { ...project, packages };
    })
  );
}

export async function getDashboardData() {
  const projects = await getProjectsWithPackages();
  const packages = projects.flatMap((project) => project.packages);
  const reviews = [];
  const changes = [];
  const activities = [];

  for (const pkg of packages) {
    if (pkg.proposals?.[0]?.count > 0) {
      const proposalsResult = await proposalService.getProposalsForPackage(pkg.id)
        .then((value) => ({ status: 'fulfilled', value }))
        .catch((reason) => ({ status: 'rejected', reason }));

      if (proposalsResult.status === 'fulfilled') proposalsResult.value.forEach((proposal) => {
        activities.push({
          id: `proposal-${proposal.id}`,
          title: `عرض من ${proposal.contractor?.business_name || 'مقاول'}`,
          packageTitle: pkg.title,
          date: proposal.submitted_at || proposal.created_at,
        });
      });
    }

    if (executionStatuses.includes(pkg.status)) {
      const [milestonesResult, requestsResult] = await Promise.all([
        executionService.getMilestones(pkg.id)
          .then((value) => ({ status: 'fulfilled', value }))
          .catch((reason) => ({ status: 'rejected', reason })),
        executionService.getChangeRequests(pkg.id)
          .then((value) => ({ status: 'fulfilled', value }))
          .catch((reason) => ({ status: 'rejected', reason })),
      ]);

      const milestones = milestonesResult.status === 'fulfilled' ? milestonesResult.value : [];
      milestones.forEach((milestone) => {
        if (milestone.status === 'submitted_for_review') {
          reviews.push({ ...milestone, packageId: pkg.id, packageTitle: pkg.title });
        }

        milestone.progress_updates?.forEach((update) => {
          activities.push({
            id: `update-${update.id}`,
            title: `تحديث تقدم لمرحلة ${milestone.title}`,
            packageTitle: pkg.title,
            date: update.created_at,
          });
        });
      });

      const requests = requestsResult.status === 'fulfilled' ? requestsResult.value : [];
      requests.forEach((request) => {
        if (request.status === 'submitted') {
          changes.push({ ...request, projectId: pkg.project_id });
        }

        activities.push({
          id: `change-${request.id}`,
          title: `طلب تغيير: ${request.title}`,
          packageTitle: pkg.title,
          date: request.created_at,
        });
      });
    }
  }

  const uniqueActivities = [...new Map(activities.map((activity) => [activity.id, activity])).values()];
  uniqueActivities.sort((a, b) => new Date(b.date) - new Date(a.date));

  return { projects, reviews, changes, activities: uniqueActivities.slice(0, 3) };
}
