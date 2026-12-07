import { createStaffWorker } from '../../server/epic-l-policy2-staff/worker.mjs';

export default createStaffWorker({
  async executeCaseBatch(env, request, statements) {
    const fault = request.headers.get('X-B09B-Fixture');
    if (fault === 'pause') await env.TEST_CONTROL.fetch('http://test-control/pause');
    if (fault === 'rollback') {
      statements.push(env.STAFF_DB.prepare("INSERT INTO staff_workspace_guard VALUES (1, 'LOCAL_SYNTHETIC')"));
    }
    const result = await env.STAFF_DB.batch(statements);
    if (fault === 'ambiguous') throw new Error('Synthetic lost D1 success response');
    return result;
  },
});
