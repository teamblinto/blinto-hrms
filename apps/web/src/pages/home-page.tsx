import { useQuery } from '@tanstack/react-query';

import { env } from '../lib/env';
import { getApiHealth } from '../lib/api';

const workspaceItems = [
  ['NestJS API', 'Validated configuration, structured logs, health checks, and OpenAPI'],
  ['React client', 'Vite, React Query, typed API contracts, and production assets'],
  ['Shared packages', 'One source for types, utilities, lint, format, and TypeScript rules'],
] as const;

export function HomePage(): React.JSX.Element {
  const health = useQuery({
    queryFn: ({ signal }) => getApiHealth(signal),
    queryKey: ['api-health'],
  });

  const isHealthy = health.data?.status === 'ok';

  return (
    <main>
      <header className="nav-shell">
        <a className="brand" href="/" aria-label={`${env.VITE_APP_NAME} home`}>
          <span className="brand-mark">M</span>
          <span>{env.VITE_APP_NAME}</span>
        </a>
        <a className="docs-link" href="/api/docs" target="_blank" rel="noreferrer">
          API docs <span aria-hidden="true">↗</span>
        </a>
      </header>

      <section className="hero">
        <div className="eyebrow">Production foundation</div>
        <h1>
          Build the product.
          <br />
          The platform is ready.
        </h1>
        <p className="hero-copy">
          A typed full-stack workspace with fast local feedback, deterministic builds, and clear
          deployment boundaries.
        </p>
        <div className="actions">
          <a className="primary-action" href="/api/docs" target="_blank" rel="noreferrer">
            Explore the API
          </a>
          <code>pnpm dev</code>
        </div>
      </section>

      <section className="status-panel" aria-live="polite">
        <div>
          <span className={`status-dot ${isHealthy ? 'status-dot--healthy' : ''}`} />
          <span className="status-label">API status</span>
        </div>
        <strong>
          {health.isPending ? 'Checking…' : isHealthy ? 'All systems operational' : 'Unavailable'}
        </strong>
      </section>

      <section className="workspace-grid" aria-label="Workspace capabilities">
        {workspaceItems.map(([title, description], index) => (
          <article key={title}>
            <span className="card-number">0{index + 1}</span>
            <h2>{title}</h2>
            <p>{description}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
