export const OPERATION_STATES = [
  'DRAFT', 'PLANNING', 'PLAN_READY', 'AWAITING_APPROVAL', 'APPROVED', 'QUEUED', 'RUNNING', 'WAITING_PROVIDER',
  'VERIFYING', 'SUCCEEDED', 'FAILED', 'CANCEL_REQUESTED', 'CANCELLED', 'ROLLING_BACK', 'PARTIAL_FAILURE',
] as const;
export type OperationState = (typeof OPERATION_STATES)[number];

/**
 * Which state may follow which. SUCCEEDED can only be reached through VERIFYING, so nothing is
 * ever reported as deployed before its health was checked.
 */
export const TRANSITIONS: Readonly<Record<OperationState, readonly OperationState[]>> = {
  DRAFT: ['PLANNING', 'CANCELLED'],
  PLANNING: ['PLAN_READY', 'FAILED', 'CANCELLED'],
  PLAN_READY: ['AWAITING_APPROVAL', 'APPROVED', 'CANCELLED'],
  AWAITING_APPROVAL: ['APPROVED', 'CANCELLED'],
  APPROVED: ['QUEUED', 'CANCELLED'],
  QUEUED: ['RUNNING', 'CANCELLED'],
  RUNNING: ['WAITING_PROVIDER', 'VERIFYING', 'CANCEL_REQUESTED', 'ROLLING_BACK', 'FAILED', 'PARTIAL_FAILURE'],
  WAITING_PROVIDER: ['RUNNING', 'VERIFYING', 'CANCEL_REQUESTED', 'ROLLING_BACK', 'FAILED', 'PARTIAL_FAILURE'],
  VERIFYING: ['SUCCEEDED', 'CANCEL_REQUESTED', 'ROLLING_BACK', 'FAILED', 'PARTIAL_FAILURE'],
  CANCEL_REQUESTED: ['CANCELLED', 'ROLLING_BACK', 'PARTIAL_FAILURE', 'SUCCEEDED'],
  ROLLING_BACK: ['CANCELLED', 'FAILED', 'PARTIAL_FAILURE'],
  FAILED: ['QUEUED'],
  PARTIAL_FAILURE: ['QUEUED', 'ROLLING_BACK'],
  SUCCEEDED: [],
  CANCELLED: [],
};

export const canMove = (from: OperationState, to: OperationState): boolean => TRANSITIONS[from].includes(to);

/** Nothing is running any more. FAILED and PARTIAL_FAILURE can still be tried again. */
export const isSettled = (s: OperationState): boolean =>
  s === 'SUCCEEDED' || s === 'CANCELLED' || s === 'FAILED' || s === 'PARTIAL_FAILURE';
