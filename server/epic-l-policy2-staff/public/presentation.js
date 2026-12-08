'use strict';

// The canonical API vocabulary stays in the domain. This file is the employee-facing translation.
const staffCopy = (() => {
  const areas = {
    cases: ['Support requests', 'Request list'],
    registrations: ['Machine registrations', 'Registered machines'],
    recovery: ['Processing attention', 'Processing queue'],
    identities: ['Staff access', 'Employee access'],
  };
  const status = {
    SUBMITTED: 'New', ACKNOWLEDGED: 'Acknowledged', TRIAGED: 'Initial review complete',
    WAITING_CUSTOMER: 'Waiting for customer', GUIDANCE_ACTIVE: 'Providing guidance', PARTS_SUPPORT: 'Parts support',
    MANUFACTURER_ESCALATED: 'With manufacturer', CARRIER_CLAIM_ASSISTANCE: 'Carrier claim assistance',
    SAFETY_HOLD: 'Safety review', RESOLVED: 'Resolved', CLOSED: 'Closed', RECOVERY_REQUIRED: 'Needs investigation',
  };
  const category = {
    WARRANTY_DECISION: 'Warranty question', TECHNICAL_GUIDANCE: 'Technical support', PARTS_QUESTION: 'Parts question',
    MANUFACTURER_REFERRAL: 'Manufacturer referral', SHIPPING_CLAIM: 'Shipping claim',
  };
  const transition = {
    TRIAGED: ['Complete initial review', 'Move the request into reviewed work so the team can plan the next step.'],
    WAITING_CUSTOMER: ['Mark as waiting for customer', 'Record that more information is needed from the customer. This does not send a message.'],
    GUIDANCE_ACTIVE: ['Move to technical guidance', 'Record that technical guidance work is in progress.'],
    PARTS_SUPPORT: ['Move to parts support', 'Record that the next step is parts support.'],
    RESOLVED: ['Mark as resolved', 'Confirm that the request was addressed and select the supporting evidence.', true],
    CLOSED: ['Close request', 'Close this request. Only an employee with reopening authority can reopen it.', true],
  };
  const action = {
    assign: ['Assign request', 'Choose an employee to take responsibility for this request.'],
    note: ['Add private note', 'Record a staff observation for other employees with access to this request.'],
    evidence: ['Add supporting evidence', 'Describe the evidence and where authorized staff can find it.'],
    acknowledge: ['Record acknowledgement', 'Record acknowledgement and the pending delivery obligation.'],
    reopen: ['Reopen request', 'Return this request to review. Your reason and supporting evidence will be recorded.', true],
    'safety-interrupt': ['Place on safety hold', 'Record the safety concern and stop ordinary support actions until it is reviewed.', true],
    'safety-disposition': ['Record safety review outcome', 'Return the request to governed support review. This action does not tell the customer to resume machine operation.', true],
    'request-reopening-review': ['Request reopening review', 'Give Kevin temporary access to review this closed or resolved request. Kevin still needs case evidence to reopen it.', true],
    approve: ['Approve employee access', 'Activate the permissions listed for this verified employee.', true],
    'revoke-grant': ['Remove a permission', 'Remove one permission. The employee keeps their other permissions. Removing request access or status-change permission may leave requests needing reassignment.', true],
    'revoke-binding': ['Remove workspace access', 'End this employee’s workspace access. A queue coordinator can reassign their outstanding requests.', true],
  };
  const event = {
    STAFF_PRIVATE_NOTE: 'Private note added', STAFF_EVIDENCE_REFERENCE: 'Supporting evidence added',
    STAFF_INITIAL_ROUTING: 'Initial responsibilities recorded',
    STAFF_REOPENING_REVIEW_REQUESTED: 'Reopening review requested',
    STAFF_COMMAND_RECORDED: 'Staff decision recorded', SYNTHETIC_STAFF_FIXTURE_LOADED: 'Demo scenario prepared',
    DURABLE_RECEIPT_COMMITTED: 'Request received', DOMAIN_PROCESSING_COMMITTED: 'Request entered the workspace',
    RECORD_CREATED: 'Record opened', RECORD_ACCESSED: 'Record viewed',
    SUPPORT_CASE_OWNER_ASSIGNED: 'Request assigned', SUPPORT_CASE_ORDINARY_TRANSITION: 'Status changed',
    SUPPORT_CASE_REOPENED_BY_VERIFIED_KEVIN_AUTHORITY: 'Request reopened after review',
    SUPPORT_ACKNOWLEDGEMENT_CREATED: 'Acknowledgement entered',
    SUPPORT_ACKNOWLEDGEMENT_NOTIFICATION_QUEUED: 'Acknowledgement waiting for delivery',
    STATIC_STOP_USE_WARNING_GENERATED: 'Stop-use warning prepared', SAFETY_INTERRUPT_ENTERED: 'Safety hold applied',
    STOP_USE_WARNING_RECONCILED: 'Stop-use warning delivery reviewed',
    SUPPORT_NOTIFICATION_RECOVERY_RECORDED: 'Delivery problem recorded',
    SUPPORT_NOTIFICATION_RECOVERY_CLEARED: 'Delivery problem reconciled',
    AUTHORIZED_SAFETY_HOLD_EXIT: 'Authorized safety review recorded',
    BOOTSTRAP: 'Demo access set up', IDENTITY_VERIFIED: 'Sign-in verified', APPROVE: 'Workspace access approved',
    REVOKE_GRANT: 'Permission removed', REVOKE_BINDING: 'Workspace access removed',
  };
  const permission = {
    case: ['View requests', 'Open requests within the assigned scope.'],
    context: ['Read customer reports and staff notes', 'See the request narrative and private staff notes.'],
    assign: ['Assign requests', 'Choose an eligible employee to take responsibility.'],
    registration: ['View machine registrations', 'Review recorded registration and first-use information.'],
    recovery: ['View processing attention', 'Inspect requests the processing service is handling or has flagged for investigation.'],
    receipt: ['View receipt references', 'See the original submission reference where applicable.'],
    restricted: ['Review restricted evidence', 'View supporting evidence and other restricted details.'],
    note: ['Add private notes', 'Record a staff observation on an eligible request.'],
    evidence: ['Add supporting evidence', 'Record a description and reference to evidence.'],
    acknowledge: ['Record acknowledgements', 'Record the acknowledgement and delivery obligation.'],
    transition: ['Change request status', 'Use the status changes available on an eligible request.'],
    'safety-interrupt': ['Place requests on safety hold', 'Stop ordinary actions on a request when a safety concern is reported.'],
    reopen: ['Reopen requests', 'Reopen an eligible request with verified decision authority and supporting evidence.'],
    'safety-disposition': ['Record a safety review outcome', 'Record an eligible outcome with verified authority and supporting evidence.'],
    'identity-admin': ['Manage staff access', 'Review, approve and remove employee access. This permission does not provide access to customer requests.'],
  };
  const availability = {
    SAFETY_HOLD: 'A safety hold is active. Ordinary status changes are paused while the safety concern is reviewed.',
    NOTIFICATION_PENDING: 'A required notification is still unresolved. The request cannot be resolved, closed, or released from a safety hold until delivery is reconciled.',
    ASSIGNEE_UNAVAILABLE: 'The assigned employee can no longer handle this request. A queue coordinator can reassign it.',
    DECISION_AUTHORITY_REQUIRED: 'A verified decision-maker must record a reopening or safety outcome.',
    ASSIGNED_EMPLOYEE_REQUIRED: 'The assigned employee must confirm resolution using supporting evidence.',
    READ_ONLY: 'Your access allows you to review this request. You have no available actions here.',
  };
  const registration = {
    REGISTERED: 'Registered', SUBMITTED: 'Registration received', PENDING_REVIEW: 'Review pending',
    NOT_STARTED: 'Customer reported no first use', DECLARED_DATE: 'Date reported by customer', UNKNOWN: 'Not provided',
    NOT_VERIFIED: 'Ownership has not been verified', UNVERIFIED: 'Ownership has not been verified',
    VERIFIED: 'Ownership verified', PENDING: 'Review pending', PENDING_VERIFICATION: 'Verification pending',
    CUSTOMER_REPORTED: 'Reported by customer', CUSTOMER_DECLARED: 'Declared by customer',
    LEGACY_PHYSICAL_SERIAL: 'Historical physical serial record', HISTORICAL_PHYSICAL_SERIAL: 'Historical physical serial record',
  };
  const access = {
    PENDING: 'Awaiting approval', ACTIVE: 'Active access', REVOKED: 'Access removed',
    PROPOSED: 'Proposed', VERIFIED: 'Sign-in verified', UNVERIFIED: 'Sign-in not yet verified',
    human: 'Employee', service: 'Service account',
    all: 'All eligible records', assigned: 'Assigned requests only', safety: 'Safety reviews only',
  };
  const processing = {
    RECEIVED: 'Waiting to be processed', PROCESSING: 'Processing in progress', STARTED: 'Attempt started',
    RETRY_REQUIRED: 'Waiting for another attempt', COMPLETED: 'Processing completed', REJECTED: 'Submission rejected',
    REGISTRATION: 'Machine registration', SUPPORT: 'Support request',
    PROCESSING_LEASE_EXPIRED: 'This attempt ended before processing completed.',
    DOMAIN_PROCESSING_RETRY_REQUIRED: 'The processing service could not complete this attempt.',
    SYNTHETIC_FIXTURE_FAILURE: 'This demo attempt could not complete.',
  };
  const safety = {
    EXPLICIT_HAZARD: 'Customer reported a safety concern', AMBIGUOUS_REVIEW_REQUIRED: 'Safety information needs review',
    NO_HAZARD_REPORTED: 'No safety concern reported', NOT_CREATED: 'Acknowledgement not yet recorded',
    NOTIFICATION_QUEUED: 'Acknowledgement waiting for delivery', DELIVERED: 'Delivery recorded',
  };
  const errors = {
    RECORD_VERSION_CONFLICT: ['Someone updated this request.', 'Your draft is still here. Review the latest request, then decide whether to save it.'],
    NOTIFICATION_CHANGED: ['Delivery information changed.', 'Review the latest delivery activity before confirming an outcome.'],
    NOTIFICATION_RECOVERY_DENIED: ['Recovery is restricted for this request.', 'Ask the assigned employee or failed-delivery coordinator to review it.'],
    NOTIFICATION_EVIDENCE_REQUIRED: ['Matching delivery evidence is missing.', 'Wait for the delivery service to supply evidence for this attempt.'],
    BINDING_CHANGED: ['Someone updated this employee’s access.', 'Review the latest permissions before saving your change. Your reason is still here.'],
    SAVE_UNCERTAIN: ['The workspace could not confirm the save.', 'Retry the same save. The workspace will check whether it was already recorded.'],
    ACCESS_SAVE_UNCERTAIN: ['The workspace could not confirm the access change.', 'Review access history and current permissions before submitting another change. Your reason is still here.'],
    CASE_EVIDENCE_REQUIRED: ['This decision needs supporting evidence.', 'Select evidence already recorded for this request. If you cannot see any, ask a reviewer with evidence access.'],
    INVALID_STAFF_INPUT: ['Some information needs attention.', 'Check the selected employee, evidence, or text fields before saving.'],
    BODY_TOO_LARGE: ['There is too much text to save.', 'Shorten your draft and try again.'],
    ASSIGNEE_UNAVAILABLE: ['This employee is no longer available.', 'Review the latest request and choose another eligible employee.'],
    INVALID_ASSIGNEE: ['That employee is unavailable for assignment.', 'Review current assignments and choose an eligible employee.'],
    STAFF_PERMISSION_DENIED: ['You cannot make this change with your current access.', 'Ask the queue coordinator or access administrator who can take this action.'],
    AUTHORIZATION_CHANGED: ['Your permissions changed before this could be saved.', 'Ask the workspace access administrator to review your access.'],
    STAFF_BINDING_REQUIRED: ['This sign-in has no active workspace access.', 'Ask the access administrator to review the employee’s access.'],
    INTERACTIVE_HUMAN_REQUIRED: ['This sign-in belongs to a service account.', 'Use an approved employee sign-in to open the workspace.'],
    IDENTITY_DENIED: ['This employee cannot sign in.', 'Choose an active synthetic employee for the demonstration.'],
    SELF_ADMINISTRATION_DENIED: ['You cannot approve or change your own access.', 'Ask a different authorized administrator to review the change.'],
    AUTHORIZATION_INPUT_INVALID: ['The access change could not be saved.', 'Check the employee’s current permissions and enter a reason.'],
    AUTHORITY_EVIDENCE_REQUIRED: ['This decision requires verified authority.', 'Refer the request to an authorized decision-maker.'],
    LAST_ADMINISTRATOR: ['Removing this access would leave no administrator.', 'Keep one active administrator and follow the approved replacement procedure.'],
    REOPENING_REVIEW_PENDING: ['A reopening review is already open.', 'Wait for the reviewer to act or for the current review to expire.'],
    REOPENING_REVIEW_DENIED: ['A reopening review is unavailable for this request.', 'Check the request status and reviewer availability.'],
    ASSIGNED_OWNER_RESOLUTION_REQUIRED: ['Only the assigned employee can confirm resolution.', 'Ask the assigned employee to review the evidence.'],
    UNRESOLVED_NOTIFICATION_BLOCKS_CASE_COMPLETION: ['A required notification is unresolved.', 'Leave the request open until delivery has been reconciled.'],
    WARNING_DELIVERY_UNRESOLVED: ['The stop-use warning is still unresolved.', 'Keep the safety hold in place and refer the warning to the authorized reviewer.'],
    ACTIVE_SAFETY_HOLD: ['The safety hold is still active.', 'Keep the request on hold and refer the concern to the authorized reviewer.'],
    INVALID_ORDINARY_TRANSITION: ['That status change is unavailable.', 'Review the current status and choose one of the available actions.'],
    EXTERNAL_WORKFLOW_BLOCKED: ['This action needs an operational workflow that is unavailable here.', 'Keep the request open and ask the queue coordinator how it should be handled.'],
    WORKSPACE_RECORD_NOT_FOUND: ['This record is unavailable to your sign-in.', 'Return to the list and select a request or employee you can access.'],
    STAFF_COMMAND_REUSE: ['The previous save does not match this draft.', 'Review the latest request activity before attempting another save.'],
    STAFF_ACTION_ALREADY_RECORDED: ['This action is already on the request.', 'Review the latest activity before making another change.'],
    ACKNOWLEDGEMENT_BLOCKED: ['Acknowledgement is unavailable for this request.', 'Review the current request and choose an available action.'],
    STAFF_WORKSPACE_DISABLED: ['The workspace is unavailable.', 'Ask the workspace administrator to confirm access.'],
    SESSION_REQUIRED: ['Your sign-in is no longer active.', 'Sign in again before opening records or saving changes.'],
  };
  Object.assign(errors, {
    STAFF_ASSERTION_INVALID: errors.SESSION_REQUIRED,
    UNKNOWN_OR_UNAUTHORIZED_TRANSITION: errors.INVALID_ORDINARY_TRANSITION,
    CASE_NOT_REOPENABLE: ['This request cannot be reopened at its current status.', 'Review the latest request and its available actions.'],
    CLOSED_CASE_ASSIGNMENT_FORBIDDEN: ['The request is closed.', 'Ask an employee with reopening authority to review it before reassigning.'],
    SAFETY_DISPOSITION_EVIDENCE_REQUIRED: errors.CASE_EVIDENCE_REQUIRED,
    NO_ACTIVE_SAFETY_HOLD: ['There is no active safety hold to review.', 'Check the latest request status and safety history.'],
    STAFF_PROVIDER_UNAVAILABLE: ['Staff sign-in is temporarily unavailable.', 'Try again later or ask the workspace administrator for help.'],
  });

  function display(group, value, fallback = 'Details unavailable') {
    return Object.hasOwn(group, value) ? group[value] : fallback;
  }
  function failure(code, status) {
    const fallback = status === 403 ? errors.STAFF_PERMISSION_DENIED : status === 401 ? errors.SESSION_REQUIRED
      : status === 422 ? ['This change is unavailable.', 'Review the current record and check the information you entered.']
        : ['The workspace could not complete this request.', 'Try again. If it keeps happening, ask the workspace administrator for help.'];
    return display(errors, code, fallback);
  }
  return { areas, status, category, transition, action, event, permission, availability, registration, access, processing, safety, display, failure };
})();
