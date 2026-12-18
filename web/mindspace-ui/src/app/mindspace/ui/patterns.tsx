import * as React from 'react';
import { Card, CardHeader, CardTitle, CardContent, CardDescription, Badge } from './primitives';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="ms-page-header">
      <div>
        <h1>{title}</h1>
        {description && <p className="ms-muted">{description}</p>}
      </div>
      {actions && <div className="ms-row">{actions}</div>}
    </header>
  );
}
export function MetricCard({
  title,
  value,
  description,
  tone = 'neutral',
}: {
  title: string;
  value: React.ReactNode;
  description?: string;
  tone?: 'neutral' | 'good' | 'warn' | 'bad';
}) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{title}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="ms-metric-value">{value}</div>
        {description && <Badge tone={tone}>{description}</Badge>}
      </CardContent>
    </Card>
  );
}
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="ms-empty ms-stack">
      <CardTitle>{title}</CardTitle>
      <p className="ms-muted">{description}</p>
      {action && <div>{action}</div>}
    </div>
  );
}
export function Field({
  label,
  id,
  error,
  children,
}: {
  label: string;
  id: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ms-field">
      <label htmlFor={id} className="ms-label">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="ms-muted" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
