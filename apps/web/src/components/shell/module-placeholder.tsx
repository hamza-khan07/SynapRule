import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export interface ModulePlaceholderProps {
  title: string;
  description: string;
  scopeTag: string;
  endpoints?: readonly string[];
}

/**
 * Accessible workspace screen placeholder rendered inside DashboardShell
 * for route modules whose interactive UI screens are scheduled next.
 */
export function ModulePlaceholder({
  title,
  description,
  scopeTag,
  endpoints = [],
}: ModulePlaceholderProps) {
  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="page-heading" className="text-2xl font-semibold tracking-tight">
            {title}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <Badge variant="outline">{scopeTag}</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Module Ready for UI Integration</CardTitle>
          <CardDescription>
            Role-based access and session routing are active. Full interactive controls for this
            screen will be built in the upcoming UI step.
          </CardDescription>
        </CardHeader>
        {endpoints.length > 0 ? (
          <CardContent className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Connected API Endpoints
            </p>
            <ul className="space-y-1 text-sm font-mono text-muted-foreground">
              {endpoints.map((endpoint) => (
                <li key={endpoint}>{endpoint}</li>
              ))}
            </ul>
          </CardContent>
        ) : null}
      </Card>
    </section>
  );
}
