import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import sql from 'mssql';

const password = readFileSync('/run/config/reader-password', 'utf8').trim();
const connection = new sql.ConnectionPool({
  server: 'tts-sql',
  user: 'tts_catalog_reader',
  database: 'english_learning_tts',
  password,
  connectionTimeout: 2000,
  requestTimeout: 2200,
  pool: { min: 0, max: 6, idleTimeoutMillis: 30000 },
  options: { encrypt: true, trustServerCertificate: true },
});
connection.on('error', () => console.error('SQL Server connection unavailable'));
let connecting;
async function pool() {
  if (connection.connected) return connection;
  if (!connecting) connecting = connection.connect().finally(() => { connecting = undefined; });
  return connecting;
}

const parts = [
  ['read-aloud','repeat','image','retell','short','group','situation','swt','essay'],
  ['fib-drop','r-many','reorder','fib-drag','r-one'],
  ['sst','l-many','fib-type','summary','l-one','missing','wrong','dictation'],
];
const sections = new Map(parts.flatMap(part => part.map(kind => [kind, [kind]])));
parts.forEach((kinds, i) => sections.set('part-' + (i + 1), kinds));
sections.set('speaking', parts[0].slice(0, 7));

async function exercises(kinds) {
  const query = (await pool()).request();
  const where = kinds.map((kind, i) => {
    query.input('kind' + i, sql.VarChar(35), 'resource|pte:' + kind + ':%');
    return 'item_key LIKE @kind' + i;
  });
  const { recordset } = await query.query(
    'SELECT item_key, item FROM catalog.tts_preview_pte WHERE ' + where.join(' OR '),
  );
  const groups = Object.fromEntries(kinds.map(kind => [kind, []]));
  for (const { item_key, item } of recordset) {
    const [, kind, n] = item_key.split(':');
    groups[kind][Number(n) - 1] = JSON.parse(item);
  }
  return groups;
}

function reply(res, code, data) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store, no-transform',
  });
  res.end(JSON.stringify(data));
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET') return reply(res, 405, { code: 'method_not_allowed' });
  const path = req.url?.split('?')[0] ?? '/';
  try {
    if (path === '/catalog') {
      const result = await (await pool()).request().query(
        "SELECT COUNT(*) AS questions, COUNT(CASE WHEN JSON_VALUE(item, '$.recording') IS NOT NULL THEN 1 END) AS recordings FROM catalog.tts_preview_pte",
      );
      return reply(res, 200, { source: 'sqlserver', ...result.recordset[0] });
    }
    const route = /^\/pte\/([a-z0-9-]+)$/.exec(path);
    const kinds = route && sections.get(route[1]);
    if (!kinds) return reply(res, 404, { code: 'not_found' });
    return reply(res, 200, { source: 'sqlserver', items: await exercises(kinds) });
  } catch (error) {
    console.error('PTE catalog read failed', error.code ?? error.name);
    return reply(res, 503, { code: 'catalog_unavailable' });
  }
});
server.listen(3074, '0.0.0.0');
process.once('SIGTERM', () => server.close(() => { void connection.close(); }));
