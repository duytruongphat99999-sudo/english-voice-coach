import sql from 'mssql';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const practiceRoute = /^\/public-library\/sets\/([0-9a-f-]{36})(\/submit)?$/i;
const types = ['selected','pairs','text','rating'];
const idOf = id => typeof id==='string' && uuid.test(id);
const array = (value,limit) => Array.isArray(value) && value.length<=limit;
const parseRows = (rows, fields) => rows.map(row=>{
  for(const key of fields)row[key]=row[key]?JSON.parse(row[key]):[];
  return row;
});
const failure = status => Object.assign(new Error('Invalid practice request'),{status});

async function collect(req) {
  if(req.headers['content-type']?.split(';',1)[0].trim().toLowerCase()!=='application/json') throw failure(415);
  const limit=256*1024;
  if(Number(req.headers['content-length'])>limit)throw failure(413);
  let size=0;
  const chunks=[];
  for await (const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length;
    if(size>limit){req.resume();throw failure(413);}
    chunks.push(chunk);
  }
  let value;
  try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw failure(400);}
  if(!array(value?.answers,100))throw failure(400);
  const seen=new Set();
  return value.answers.map(answer=>{
    if(!idOf(answer?.id))throw failure(400);
    const id=answer.id.toLowerCase();
    if(seen.has(id))throw failure(400);
    seen.add(id);
    const given=types.filter(key=>Object.hasOwn(answer,key));
    if(given.length!==1)throw failure(400);
    switch(given[0]){
      case 'text':
        if(typeof answer.text!=='string'||answer.text.length>4000)throw failure(400);
        return {id,text:answer.text.normalize('NFC')};
      case 'selected': {
        if(!array(answer.selected,40)||!answer.selected.every(idOf))throw failure(400);
        const selected=answer.selected.map(x=>x.toLowerCase());
        if(new Set(selected).size!==selected.length)throw failure(400);
        return {id,selected};
      }
      case 'pairs': {
        if(!array(answer.pairs,40)||!answer.pairs.every(pair=>idOf(pair?.left)&&idOf(pair?.right)))throw failure(400);
        const pairs=answer.pairs.map(({left,right})=>({left:left.toLowerCase(),right:right.toLowerCase()}));
        if(new Set(pairs.map(x=>x.left)).size!==pairs.length || new Set(pairs.map(x=>x.right)).size!==pairs.length)throw failure(400);
        return {id,pairs};
      }
      case 'rating':
        if(answer.rating!=='known'&&answer.rating!=='review')throw failure(400);
        return {id,rating:answer.rating};
    }
  });
}

export async function servePractice(req,res,match,library,reply) {
  const [,id,submit]=match;
  if(!uuid.test(id))return reply(res,404,{code:'not_found'});
  if(req.method!==(submit?'POST':'GET'))return reply(res,405,{code:'method_not_allowed'});
  try{
    if(submit){
      const answers=await collect(req);
      const query=(await library.pool()).request().input('id',sql.UniqueIdentifier,id);
      query.input('answers',sql.NVarChar(sql.MAX),JSON.stringify(answers));
      const {recordset}=await query.execute('practice.tts_submit_public_set');
      const results=parseRows(recordset,['correctOptions','acceptedTexts','correctPairs','samples','feedback']);
      const score=results.reduce((total,row)=>({
        awarded:total.awarded+(row.awarded??0),
        possible:total.possible+(row.possible??0),
      }),{awarded:0,possible:0});
      return reply(res,200,{results,score});
    }
    const query=(await library.pool()).request().input('id',sql.UniqueIdentifier,id);
    const {recordsets:[meta,questions,cards]}=await query.execute('practice.tts_open_public_set');
    return reply(res,200,{set:meta[0],questions:parseRows(questions,['options','passages','audio','steps','rubric']),
      cards:parseRows(cards,['vi','phonetics','examples'])});
  }catch(error){
    if(error.number===50404)return reply(res,404,{code:'not_found'});
    if(error.number===50400||error.status)return reply(res,error.status??400,{code:'invalid_answers'});
    throw error;
  }
}
