import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import sql from 'mssql';
import {practiceRoute,servePractice} from './public-practice.mjs';

const password = readFileSync('/run/config/reader-password', 'utf8').trim();
const config = {
  server: 'tts-sql',
  user: 'tts_catalog_reader',
  password,
  connectionTimeout: 2000,
  requestTimeout: 2200,
  pool: { min: 0, max: 6, idleTimeoutMillis: 30000 },
  options: { encrypt: true, trustServerCertificate: true },
};
function database(name) {
  const connection = new sql.ConnectionPool({...config, database:name});
  connection.on('error', () => console.error('SQL Server connection unavailable:', name));
  let connecting;
  return {connection, async pool(){
    if (connection.connected) return connection;
    if (!connecting) connecting = connection.connect().finally(() => { connecting = undefined; });
    return connecting;
  }};
}
const preview = database('english_learning_tts');
const library = database('english_learning_20261228');

const parts = [
  ['read-aloud','repeat','image','retell','short','group','situation','swt','essay'],
  ['fib-drop','r-many','reorder','fib-drag','r-one'],
  ['sst','l-many','fib-type','summary','l-one','missing','wrong','dictation'],
];
const sections = new Map(parts.flatMap(part => part.map(kind => [kind, [kind]])));
parts.forEach((kinds, i) => sections.set('part-' + (i + 1), kinds));
sections.set('speaking', parts[0].slice(0, 7));

async function exercises(kinds) {
  const query = (await preview.pool()).request();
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

const pageSize = 24;
const collections = {
  items: {table:'catalog.live_items', fields:'version_id AS id, title, title_vi, item_type AS kind, cefr_level AS level, credit', order:'item_type, title, version_id'},
  sets: {table:'practice.live_sets', fields:'set_version_id AS id, title, instructions_vi AS description, skill AS kind, cefr_level AS level', order:'skill, title, set_version_id'},
  words: {table:'vocab.live_words', fields:'sense_version_id AS id, lemma AS title, pos AS kind, vi, examples, phonetics, cefr_level AS level', order:'lemma, sense_version_id'},
};
const publicCollections = {
  items: {...collections.items, table:'catalog.tts_public_items'},
  sets: {...collections.sets, table:'practice.tts_public_sets'},
  words: {...collections.words, table:'vocab.tts_public_words'},
};
const uuid = '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}';
const detailRoute = new RegExp('^/library/items/('+uuid+')$');
const audioRoute = new RegExp('^/library/audio/('+uuid+')$');
const skills = ['reading','listening','writing','speaking','vocabulary','grammar'];
const itemKinds = ['exam','grammar','lesson','listening','news','reading','resource','writing'];
const audioKey = /^(?:daily\/[\w-]+|samples\/(?:[\w-]+\/)*[\w-]+)\.(mp3|wav)$/;

// Share only concurrent reads of the same public page. A later request
// must recheck the live views, including any changes to publication rights.
const pendingPages = new Map();
async function readPage(group, page, kind, publicOnly) {
  const {table,fields,order} = (publicOnly ? publicCollections : collections)[group];
  const query = (await library.pool()).request().input('offset',sql.Int,(page-1)*pageSize);
  const filter = kind ? (group==='items'?' WHERE item_type=@kind':' WHERE skill=@kind') : '';
  if(kind)query.input('kind',sql.VarChar(16),kind);
  const entryFields = publicOnly && group !== 'items'
    ? fields + ", (SELECT attribution, license, license_url, source_url, use_role FROM catalog.tts_public_credits c WHERE c.id=x." +
      (group==='words' ? 'sense_version_id' : 'set_version_id') + " FOR JSON PATH) AS credits"
    : fields;
  // Evaluate the expensive live set view once, even for an empty page.
  const statement = publicOnly && group==='sets'
    ? `SELECT set_version_id, title, instructions_vi, skill, cefr_level INTO #visibleSets FROM ${table}${filter};
       SELECT COUNT(*) AS total FROM #visibleSets;
       SELECT ${entryFields} FROM #visibleSets x ORDER BY ${order} OFFSET @offset ROWS FETCH NEXT ${pageSize} ROWS ONLY;`
    : `SELECT COUNT(*) AS total FROM ${table}${filter};
       SELECT ${entryFields} FROM ${table} x${filter} ORDER BY ${order} OFFSET @offset ROWS FETCH NEXT ${pageSize} ROWS ONLY;`;
  const {recordsets} = await query.query(statement);
  return {source:'sqlserver',total:recordsets[0][0].total,page,pageSize,items:recordsets[1]};
}

async function browseLibrary(path, params, res, publicOnly = false) {
  const groups = publicOnly ? publicCollections : collections;
  const blocks = publicOnly ? 'catalog.tts_public_blocks' : 'catalog.live_blocks';
  const audio = publicOnly ? 'catalog.tts_public_audio' : 'catalog.tts_library_audio';
  if(path==='/library'){
    const group = params.get('group') || 'items';
    const page = Number(params.get('page') || 1);
    const kind = params.get('kind') || '';
    const validKinds=group==='items'?itemKinds:publicOnly&&group==='sets'?skills:[];
    if(!Object.hasOwn(groups,group) || !Number.isInteger(page) || page<1 || page>100 ||
      (kind && !validKinds.includes(kind))){
      return reply(res,400,{code:'invalid_page'});
    }
    if(!publicOnly)return reply(res,200,await readPage(group,page,kind,false));
    const key = `${group}:${page}:${kind}`;
    let pending = pendingPages.get(key);
    if(!pending){
      pending = readPage(group,page,kind,true).finally(()=>pendingPages.delete(key));
      pendingPages.set(key,pending);
    }
    return reply(res,200,await pending);
  }
  const detail=detailRoute.exec(path);
  if(detail){
    const query=(await library.pool()).request().input('id',sql.UniqueIdentifier,detail[1]);
    const {recordsets}=await query.query(
      `SELECT version_id AS id, title, title_vi, language, item_type AS kind, credit, external_url FROM ${groups.items.table} WHERE version_id=@id;
       SELECT block_id AS id, text, block_type AS kind, language, speaker_label AS speaker FROM ${blocks} WHERE version_id=@id AND text IS NOT NULL ORDER BY order_index,block_id;
       SELECT DISTINCT media_id AS id, mime_type AS mime FROM ${audio} WHERE version_id=@id ORDER BY id;
       ${publicOnly ? 'SELECT id, attribution, license, license_url, source_url, use_role FROM catalog.tts_public_credits WHERE id=@id OR id IN (SELECT media_id FROM catalog.tts_public_audio WHERE version_id=@id) ORDER BY id, attribution;' : ''}`
    );
    const item=recordsets[0][0];
    if(!item)return reply(res,404,{code:'not_found'});
    return reply(res,200,{item,blocks:recordsets[1],audio:recordsets[2],credits:recordsets[3]??[]});
  }
  const media=audioRoute.exec(path);
  if(media){
    const query=(await library.pool()).request().input('id',sql.UniqueIdentifier,media[1]);
    const {recordset}=await query.query(`SELECT TOP (1) storage_key FROM ${audio} WHERE media_id=@id`);
    const key=recordset[0]?.storage_key;
    if(!key||!audioKey.test(key))return reply(res,404,{code:'not_found'});
    res.writeHead(200,{'X-Accel-Redirect':'/_tts_library_media/'+key});
    return res.end();
  }
  return reply(res,404,{code:'not_found'});
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const practice = practiceRoute.exec(path);
    if (practice) return await servePractice(req,res,practice,library,reply);
    if (req.method !== 'GET') return reply(res, 405, { code: 'method_not_allowed' });
    if (path === '/public-library' || path.startsWith('/public-library/')) return await browseLibrary('/'+path.slice('/public-'.length),url.searchParams,res,true);
    if (path === '/library' || path.startsWith('/library/')) return await browseLibrary(path,url.searchParams,res);
    if (path === '/catalog') {
      const result = await (await preview.pool()).request().query(
        "SELECT COUNT(*) AS questions, COUNT(CASE WHEN JSON_VALUE(item, '$.recording') IS NOT NULL THEN 1 END) AS recordings FROM catalog.tts_preview_pte",
      );
      return reply(res, 200, { source: 'sqlserver', ...result.recordset[0] });
    }
    const route = /^\/pte\/([a-z0-9-]+)$/.exec(path);
    const kinds = route && sections.get(route[1]);
    if (!kinds) return reply(res, 404, { code: 'not_found' });
    return reply(res, 200, { source: 'sqlserver', items: await exercises(kinds) });
  } catch (error) {
    console.error('Learning API request failed', error.code ?? error.name);
    return reply(res, 503, { code: 'catalog_unavailable' });
  }
});
server.listen(3074, '0.0.0.0');
process.once('SIGTERM', () => server.close(() => { void Promise.allSettled([preview.connection.close(),library.connection.close()]); }));
