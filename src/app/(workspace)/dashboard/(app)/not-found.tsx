import { dashboardPath } from '@/lib/officers/dashboard-url';
import { FileQuestion } from 'lucide-react';
import { LinkButton } from '@/components/ui/button';
import { EmptyState } from '@/components/workspace/EmptyState';
import { Panel } from '@/components/workspace/Panel';

/** A listing page for an id that doesn't exist (deleted or mistyped). */
export default function DashboardNotFound() {
  return (
    <Panel>
      <EmptyState
        icon={FileQuestion}
        headingLevel="h2"
        title="This page doesn’t exist"
        description="It may have been deleted, or the link is mistyped."
        action={
          <LinkButton variant="ws-secondary" size="ws" href={dashboardPath()}>
            Back to the dashboard
          </LinkButton>
        }
      />
    </Panel>
  );
}
