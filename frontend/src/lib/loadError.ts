import { apiErrorStatus } from '../api/_shared';

/** True when a failed load should show "could not load" rather than "not found". */
export const isLoadFailure = (err: unknown): boolean => err != null && apiErrorStatus(err) !== 404;
