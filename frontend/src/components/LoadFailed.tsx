import { AlertTriangle } from 'lucide-react';
import { apiErrorDetail } from '../api/_shared';
import { Button, EmptyState } from './ui';

/** A failed analytics load: says it failed (not "not found") and offers a retry. */
export function LoadFailed({ error, onRetry, what = 'these analytics' }: { error: unknown; onRetry: () => void; what?: string }) {
  const detail = apiErrorDetail(error);
  return (
    <div role="alert">
      <EmptyState
        icon={AlertTriangle}
        title={`Could not load ${what}`}
        description={detail ? `${detail} Your data is safe; try again in a moment.` : 'The server did not answer. Your data is safe; try again in a moment.'}
      >
        <Button onClick={onRetry}>Try again</Button>
      </EmptyState>
    </div>
  );
}
