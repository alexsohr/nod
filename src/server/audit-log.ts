import type { FastifyInstance } from 'fastify';

export interface AuditEntry {
  ts: string;
  event: 'audit';
  method: string;
  route: string;
  status: number;
  outcome: 'ok' | 'denied' | 'error';
  ip?: string;
  forwardedFor?: string;
}

export type AuditLogSink = (entry: AuditEntry) => void;

const auditedPrefixes = [
  '/api/access',
  '/api/vault',
  '/api/apps',
  '/api/models',
  '/api/channels',
  '/api/account',
  '/api/preferences',
  '/api/trust',
  '/api/schedules',
  '/api/chrome-browser',
  '/api/computer-use',
  '/api/local-files',
  '/api/memory',
  '/api/bots',
  '/api/conversation/reset',
];

const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function matchesAuditedPrefix(route: string) {
  return auditedPrefixes.some((prefix) => route === prefix || route.startsWith(`${prefix}/`));
}

function sanitizeAuditRoute(routeOptionsUrl: string | undefined, rawUrl: string) {
  if (routeOptionsUrl) return routeOptionsUrl;
  const path = rawUrl.split('?')[0] || '/';
  return path
    .replace(/\/api\/apps\/connect\/[A-Za-z0-9_-]+/, '/api/apps/connect/:token')
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/:id');
}

function shouldAudit(method: string, route: string, status: number) {
  if (status === 401 || status === 403) return true;
  return mutatingMethods.has(method) && matchesAuditedPrefix(route);
}

function defaultAuditSink(entry: AuditEntry) {
  if (process.env.NOD_AUDIT_LOG === 'false') return;
  if (process.env.NODE_ENV === 'test' && process.env.NOD_AUDIT_LOG !== 'true') return;
  process.stdout.write(`${JSON.stringify(entry)}\n`);
}

export function registerAuditLog(app: FastifyInstance, sink: AuditLogSink = defaultAuditSink) {
  app.addHook('onResponse', async (request, reply) => {
    const route = sanitizeAuditRoute(request.routeOptions.url, request.url);
    const status = reply.statusCode;
    if (!shouldAudit(request.method, route, status)) return;
    const forwardedHeader = request.headers['x-forwarded-for'];
    const forwardedFor =
      typeof forwardedHeader === 'string'
        ? forwardedHeader.split(',')[0]?.trim().slice(0, 100) || undefined
        : undefined;
    sink({
      ts: new Date().toISOString(),
      event: 'audit',
      method: request.method,
      route,
      status,
      outcome: status === 401 || status === 403 ? 'denied' : status >= 400 ? 'error' : 'ok',
      ...(request.ip ? { ip: request.ip } : {}),
      ...(forwardedFor ? { forwardedFor } : {}),
    });
  });
}
