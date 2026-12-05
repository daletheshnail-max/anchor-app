// Hash routes for the static shell. SOS opens only from the app path,
// so a support or terms link cannot boot the crisis screen by accident.
export function appBootFromHash(hash) {
  const raw = (hash || '#/').replace(/^#/, '');
  const q = raw.indexOf('?');
  const pathPart = (q === -1 ? raw : raw.slice(0, q)) || '/';
  const query = q === -1 ? '' : raw.slice(q + 1);
  const path = pathPart.startsWith('/') ? pathPart : '/' + pathPart;
  const sos = /(^|&)sos=1(&|$)/.test(query);
  return { path, query, bootSOS: path === '/app' && sos };
}
