// The function must enforce hosted security even if Vercel system variables are disabled.
process.env.DEAR_DIARY_SERVERLESS = '1';

export default async function handler(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  // Vercel can pass rewrite parameters in the destination URL. Restore the
  // public path for Express while retaining the caller's other query parameters.
  if (url.pathname === '/api/dispatch' && url.searchParams.has('ddPath')) {
    const paths = url.searchParams.getAll('ddPath');
    const path = paths[0];
    if (paths.length !== 1 || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    url.searchParams.delete('ddPath');
    req.url = '/api/' + path + (url.searchParams.size ? '?' + url.searchParams.toString() : '');
  } else if (url.pathname.startsWith('/api/') && url.searchParams.has('ddPath')) {
    // Some runtimes retain the original path while adding rewrite parameters.
    url.searchParams.delete('ddPath');
    req.url = url.pathname + (url.searchParams.size ? '?' + url.searchParams.toString() : '');
  }
  try {
    const { getServerlessApp } = await import('../backend/dist/serverless.js');
    const app = await getServerlessApp();
    return app(req, res);
  } catch {
    // Never return connection strings or other initialization details.
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable.' } }));
  }
}
