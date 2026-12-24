// Report a problem (12/23): the staff list, shared by the Problems tab and
// its count (lib/resource.js: loads when the admin page first shows it).
import { adminFetch } from './adminAuth';
import { createResource } from './resource';

export const problemsResource = createResource(() => adminFetch('/api/admin/problems')
  .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Could not load problem reports.')))));
