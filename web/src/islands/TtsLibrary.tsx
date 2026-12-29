import {useEffect,useState} from 'preact/hooks';
import SqlPractice,{type Exercise} from './SqlPractice';
import './tts-library.css';

type Group='items'|'sets'|'words';
type Credit={id?:string;attribution:string;license?:string;license_url?:string;source_url?:string;use_role?:string};
type Entry={id:string;title:string;title_vi?:string;description?:string;kind:string;level?:string;credit?:string;vi?:string;examples?:string;phonetics?:string;credits?:string;external_url?:string};
type List={total:number;pageSize:number;items:Entry[]};
type Detail={item:Entry;blocks:{id:string;text:string;kind:string;language:string;speaker?:string}[];audio:{id:string;mime:string}[];credits?:Credit[]};

const groups:Record<Group,string>={items:'Bài học',sets:'Bộ bài tập',words:'Từ vựng'};
const names:Record<string,string>={exam:'Đề luyện',grammar:'Ngữ pháp',lesson:'Bài học',listening:'Nghe',news:'Bài báo',reading:'Đọc',resource:'Tài nguyên',writing:'Viết',speaking:'Nói',vocabulary:'Từ vựng'};
const itemKinds=['exam','grammar','lesson','listening','news','reading','resource','writing'];
const publicLibrary=()=>location.pathname==='/hoc-lieu';
const libraryPath=()=>publicLibrary()?'/learner/library':'/tts/api/library';

function useLibrary<T>(url:string){
  const [result,setResult]=useState<{url:string;data:T}|null>(null);
  const [error,setError]=useState<{url:string;status:number}|null>(null);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const load=async()=>{
      const response=await fetch(url,{signal:controller.signal});
      if(!response.ok){
        if(!controller.signal.aborted)setError({url,status:response.status});
        return;
      }
      const data=await response.json() as T;
      if(!controller.signal.aborted)setResult({url,data});
    };
    void load().catch(()=>{if(!controller.signal.aborted)setError({url,status:503});});
    return ()=>controller.abort();
  },[url,retry]);
  return {data:result?.url===url?result.data:null,error:error?.url===url?error.status:null,
    refresh:()=>{setError(null);setRetry(retry+1);}};
}

function ErrorMessage({status,retry}:{status:number;retry:()=>void}){
  const signedOut=status===401&&!publicLibrary();
  return <div role="alert"><p>{signedOut?'Phiên đăng nhập đã hết.':'Chưa mở được học liệu SQL.'}</p>
    {signedOut?<a href="/login.html?next=/tts/library">Đăng nhập lại</a>:<button type="button" onClick={retry}>Thử lại</button>}
  </div>;
}

function LiveItem({id,onBack}:{id:string;onBack:()=>void}){
  const {data,error,refresh}=useLibrary<Detail>(libraryPath()+'/items/'+encodeURIComponent(id));
  return <section class="sql-library-detail">
    <button type="button" onClick={onBack}>Quay lại danh sách</button>
    {error?<ErrorMessage status={error} retry={refresh}/>:!data?<p role="status">Đang mở bài…</p>:<>
      <h2>{data.item.title_vi||data.item.title}</h2>
      {data.item.title_vi&&data.item.title_vi!==data.item.title&&<p lang="en">{data.item.title}</p>}
      {data.audio.map((clip,i)=><audio key={clip.id} aria-label={'Bản nghe '+(i+1)} controls preload="none"><source src={libraryPath()+'/audio/'+clip.id} type={clip.mime}/></audio>)}
      {safeLink(data.item.external_url)&&<p><a href={safeLink(data.item.external_url)} target="_blank" rel="noopener noreferrer">Mở học liệu gốc</a></p>}
      {data.blocks.map(block=><p class="sql-library-block" key={block.id} lang={block.language}>{block.speaker&&<b>{block.speaker} · </b>}{block.text}</p>)}
      {data.credits?.length?<Credits credits={data.credits}/>:data.item.credit&&<p class="sql-library-credit">{data.item.credit}</p>}
      {!data.blocks.length&&!data.audio.length&&data.item.kind==='exam'&&<a href="/#/luyen-de/pte">Mở phần luyện đề</a>}
    </>}
  </section>;
}

function LiveSet({id,onBack}:{id:string;onBack:()=>void}){
  const {data,error,refresh}=useLibrary<Exercise>('/learner/library/sets/'+encodeURIComponent(id));
  return <section class="sql-library-detail">
    <button type="button" onClick={onBack}>Quay lại danh sách</button>
    {error?<ErrorMessage status={error} retry={refresh}/>:!data?<p role="status">Đang mở bộ bài…</p>:<>
      <h2>{data.set.title}</h2>
      {data.set.description&&<p>{data.set.description}</p>}
      <SqlPractice key={data.set.id} data={data}/>
    </>}
  </section>;
}

function rows<T>(input?:string):T[]{return input?JSON.parse(input) as T[]:[];}

const safeLink=(value?:string)=>value?.startsWith('https://')||value?.startsWith('http://')?value:undefined;
function Credits({credits}:{credits:Credit[]}){
  if(!credits.length)return null;
  return <details class="sql-library-credit">
    <summary>Nguồn và giấy phép</summary>
    <ul>{credits.map((credit,i)=><li key={i}>
      {safeLink(credit.source_url)?<a href={safeLink(credit.source_url)} target="_blank" rel="noopener noreferrer">{credit.attribution}</a>:credit.attribution}
      {credit.license&&<> · {safeLink(credit.license_url)?<a href={safeLink(credit.license_url)} target="_blank" rel="noopener noreferrer">{credit.license}</a>:credit.license}</>}
      {credit.use_role==='translation'?' · Bản dịch':credit.use_role==='adapted'?' · Bản biên soạn':''}
    </li>)}</ul>
  </details>;
}

export default function TtsLibrary(){
  const isPublic=publicLibrary();
  return <><a href={isPublic?'/':'/tts/web#/kham-pha'}>{isPublic?'Về trang học':'Về Khám phá'}</a>
    <h1 class="sql-library-heading">{isPublic?'Kho học liệu miễn phí':'Kho học liệu SQL'}</h1>
    <Catalog isPublic={isPublic}/></>;
}

function Catalog({isPublic}:{isPublic:boolean}){
  const [group,setGroup]=useState<Group>(()=>isPublic&&new URLSearchParams(location.search).get('loai')==='bai-tap'?'sets':'items'),[page,setPage]=useState(1),[selected,setSelected]=useState<string|null>(null);
  const [kind,setKind]=useState(()=>isPublic&&new URLSearchParams(location.search).get('loai')==='nghe'?'listening':'');
  const [skill,setSkill]=useState('');
  const {data,error,refresh}=useLibrary<List>(libraryPath()+'?group='+group+'&page='+page+(group==='items'&&kind?'&kind='+kind:group==='sets'&&skill?'&kind='+skill:''));
  if(selected)return <div class="sql-library">
    {group==='sets'?<LiveSet id={selected} onBack={()=>setSelected(null)}/>:<LiveItem id={selected} onBack={()=>setSelected(null)}/>}
  </div>;
  const max=Math.max(1,Math.ceil((data?.total??0)/(data?.pageSize??24)));
  return <div class="sql-library">
    <nav aria-label="Loại học liệu">{(Object.entries(groups) as [Group,string][]).map(([key,name])=><button key={key} type="button" aria-pressed={key===group} onClick={()=>{setGroup(key);setPage(1);}}>{name}</button>)}</nav>
    {group==='items'&&<label>Loại bài<select value={kind} onChange={e=>{setKind(e.currentTarget.value);setPage(1);}}>
      <option value="">Tất cả</option>
      {itemKinds.map(key=><option key={key} value={key}>{names[key]}</option>)}
    </select></label>}
    {isPublic&&group==='sets'&&<label>Kỹ năng<select value={skill} onChange={e=>{setSkill(e.currentTarget.value);setPage(1);}}>
      <option value="">Tất cả</option>
      {['listening','speaking','reading','writing','grammar','vocabulary'].map(key=><option key={key} value={key}>{names[key]}</option>)}
    </select></label>}
    {error?<ErrorMessage status={error} retry={refresh}/>:!data?<p role="status">Đang tải học liệu…</p>:<>
      <p role="status">{data.total} mục đã phát hành · Trang {page} / {max}</p>
      <ul class="sql-library-list">{data.items.map(item=><li key={item.id}>
        {(group==='items'||(isPublic&&group==='sets'))?<button class="sql-library-title" type="button" onClick={()=>setSelected(item.id)}>{item.title_vi||item.title}</button>:<strong lang={group==='words'?'en':undefined}>{item.title}</strong>}
        <p class="sql-library-credit">{[names[item.kind]??item.kind,item.level].filter(Boolean).join(' · ')}</p>
        {item.description&&<p>{item.description}</p>}
        {group==='words'&&<><p>{rows<string>(item.vi).join(', ')}</p>
          {rows<{text:string}>(item.phonetics).map((x,i)=><span key={i}>{x.text} </span>)}
          {rows<{en:string;vi:string}>(item.examples).map((x,i)=><p key={i}><span lang="en">{x.en}</span><br/>{x.vi}</p>)}
        </>}
        {isPublic&&item.credits&&<Credits credits={rows<Credit>(item.credits)}/>}
      </li>)}</ul>
      <nav aria-label="Phân trang">
        <button type="button" disabled={page<=1} onClick={()=>setPage(page-1)}>Trang trước</button>
        <button type="button" disabled={page>=max} onClick={()=>setPage(page+1)}>Trang sau</button>
      </nav>
    </>}
  </div>;
}
