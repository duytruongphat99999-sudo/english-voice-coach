import {useEffect,useRef,useState} from 'preact/hooks';

type Choice={id:string;role:'choice'|'match_left'|'match_right';text:string};
type Block={id:string;text:string;language:string;speaker?:string};
type Cue={id:string;startMs?:number;endMs?:number};
type Question={
  id:string; position:number; section?:string; type:string; promptEn?:string; promptVi?:string; original?:string;
  instruction?:string; options:Choice[]; passages:Block[]; audio:Cue[];
  steps:{stage:string;text:string}[]; rubric:{label:string;text:string}[];
};
type Card={id:string;term:string;vi:string[];phonetics:{text:string}[];definition?:string;examples:{en:string;vi:string}[]};
export type Exercise={set:{id:string;title:string;description:string;exercise:string;skill:string};questions:Question[];cards:Card[]};
type Pair={left:string;right:string};
type Answer={id:string;selected:string[]}|{id:string;text:string}|{id:string;pairs:Pair[]}|{id:string;rating:'known'|'review'};
type Mark={
  id:string;outcome:string;awarded?:number;possible?:number;explanation?:string;
  correctOptions:string[];acceptedTexts:string[];correctPairs:(Pair&{explanation?:string})[];
  samples:{text:string;explanation?:string}[];feedback:Block[];
};
type Result={score:{awarded:number;possible:number};results:Mark[]};

const labels:Record<string,string>={
  correct:'Đúng',incorrect:'Chưa đúng',partial:'Đúng một phần',unattempted:'Chưa trả lời',
  self_review:'Tự đối chiếu',instructional:'Đã xem hướng dẫn',known:'Đã nhớ',review:'Cần ôn lại',
};
const audioPath='/learner/library/audio/';
const promptOf=(q:Question)=>q.promptVi||q.promptEn||q.instruction||'Xem hướng dẫn';

function Clip({clip,index}:{clip:Cue;index:number}){
  const [failed,setFailed]=useState(false);
  return <div class="practice-audio">
    <audio aria-label={'Bản nghe '+(index+1)} controls preload="none" src={audioPath+clip.id}
      onLoadedMetadata={e=>{if(clip.startMs)e.currentTarget.currentTime=clip.startMs/1000;}}
      onPlay={e=>{const node=e.currentTarget;if(clip.endMs&&node.currentTime>=clip.endMs/1000)node.currentTime=(clip.startMs??0)/1000;}}
      onTimeUpdate={e=>{if(clip.endMs&&e.currentTarget.currentTime>=clip.endMs/1000)e.currentTarget.pause();}}
      onError={()=>setFailed(true)} />
    {failed&&<button type="button" onClick={e=>{setFailed(false);e.currentTarget.parentElement?.querySelector('audio')?.load();}}>Thử tải lại bản nghe</button>}
  </div>;
}

function AnswerInput({q,answer,pick,speaking}:{q:Question;answer?:Answer;pick:(a:Answer)=>void;speaking:boolean}){
  const [recording,setRecording]=useState(false);
  const [requesting,setRequesting]=useState(false);
  const [clip,setClip]=useState('');
  const [micError,setMicError]=useState(false);
  const mic=useRef<MediaRecorder|null>(null);
  const live=useRef(false);
  const micTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  useEffect(()=>{
    live.current=true;
    return ()=>{
      live.current=false;
      clearTimeout(micTimer.current);
      if(mic.current?.state==='recording')mic.current.stop();
      mic.current?.stream.getTracks().forEach(track=>track.stop());
    };
  },[]);
  useEffect(()=>()=>{if(clip)URL.revokeObjectURL(clip);},[clip]);
  const record=async()=>{
    if(mic.current?.state==='recording'){mic.current.stop();return;}
    setMicError(false);setRequesting(true);
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!live.current){stream.getTracks().forEach(track=>track.stop());return;}
      let recorder:MediaRecorder;
      try{recorder=new MediaRecorder(stream);}catch(error){stream.getTracks().forEach(track=>track.stop());throw error;}
      const parts:Blob[]=[];
      recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
      recorder.onstop=()=>{
        clearTimeout(micTimer.current);
        stream.getTracks().forEach(track=>track.stop());
        if(!live.current)return;
        setRecording(false);
        if(parts.length)setClip(URL.createObjectURL(new Blob(parts,{type:recorder.mimeType})));
      };
      recorder.start();mic.current=recorder;setRecording(true);
      micTimer.current=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},60000);
    }catch{if(live.current){setRecording(false);setMicError(true);}}
    finally{if(live.current)setRequesting(false);}
  };

  if(q.type==='guided_steps')return <details><summary>Xem các bước phân tích</summary>
    <ol>{q.steps.map((step,i)=><li key={i}>{step.text}</li>)}</ol>
  </details>;
  if(q.type==='matching'){
    const pairs=answer&&'pairs' in answer?answer.pairs:[];
    const rights=q.options.filter(o=>o.role==='match_right');
    return <fieldset><legend>Ghép từng cặp</legend>{q.options.filter(o=>o.role==='match_left').map(o=><label key={o.id}>
      <span>{o.text}</span>
      <select class="practice-match" aria-label={'Ghép với '+o.text} value={pairs.find(pair=>pair.left===o.id)?.right??''} onChange={e=>{
        const right=e.currentTarget.value;
        const rest=pairs.filter(pair=>pair.left!==o.id&&pair.right!==right);
        pick({id:q.id,pairs:right?[...rest,{left:o.id,right}]:rest});
      }}>
        <option value="">Chọn phương án</option>{rights.map((right,index)=><option key={right.id} value={right.id}
          disabled={pairs.some(pair=>pair.right===right.id&&pair.left!==o.id)}>Đoạn {String.fromCharCode(65+index)}</option>)}
      </select>
    </label>)}
      <ol type="A">{rights.map(right=><li key={right.id} lang="en">{right.text}</li>)}</ol>
    </fieldset>;
  }
  if(q.type==='single_choice'||q.type==='multi_choice'){
    const selected=answer&&'selected' in answer?answer.selected:[];
    const multi=q.type==='multi_choice';
    return <fieldset><legend>{multi?'Chọn tất cả phương án phù hợp':'Chọn một phương án'}</legend>
      {q.options.map(o=><label class="practice-option" key={o.id}>
        <input type={multi?'checkbox':'radio'} name={q.id} value={o.id} checked={selected.includes(o.id)}
          onChange={e=>pick({id:q.id,selected:multi?
            (e.currentTarget.checked?[...selected,o.id]:selected.filter(id=>id!==o.id)):[o.id]})}/>
        <span>{o.text}</span>
      </label>)}
    </fieldset>;
  }
  return <>
    <label class="practice-text">Câu trả lời<textarea maxLength={4000} rows={q.type==='open_text'?5:2}
      value={answer&&'text' in answer?answer.text:''} onInput={e=>pick({id:q.id,text:e.currentTarget.value})}/></label>
    {speaking&&q.type==='open_text'&&<div class="practice-mic">
      <button type="button" disabled={requesting} onClick={record}>{recording?'Dừng ghi âm':'Thu âm để nghe lại'}</button>
      {clip&&<audio aria-label="Bản thu của bạn" controls src={clip}/>}
      {micError&&<p role="status">Chưa mở được micrô. Bạn có thể nhập câu trả lời.</p>}
      {clip&&<small>Bản thu ở trên thiết bị. Bài nộp dùng câu trả lời đã nhập.</small>}
    </div>}
  </>;
}

function Feedback({q,mark,answer}:{q:Question;mark:Mark;answer?:Answer}){
  const option=(id:string)=>q.options.find(o=>o.id===id)?.text??'';
  return <div class="practice-feedback">
    <p><strong>{labels[mark.outcome]}</strong>{mark.possible==null?'':' · '+mark.awarded+'/'+mark.possible+' điểm'}</p>
    {!!(answer&&'text' in answer&&answer.text.trim())&&<p>Câu trả lời của bạn · <span class="sql-library-block">{(answer as {text:string}).text}</span></p>}
    {mark.correctOptions.length>0&&<p>Đáp án · {mark.correctOptions.map(option).join(' / ')}</p>}
    {mark.acceptedTexts.length>0&&<p>Đáp án · {mark.acceptedTexts.join(' / ')}</p>}
    {mark.correctPairs.length>0&&<ul>{mark.correctPairs.map(pair=><li key={pair.left}>{option(pair.left)} → {option(pair.right)} {pair.explanation}</li>)}</ul>}
    {mark.explanation&&<p>{mark.explanation}</p>}
    {mark.samples.map((sample,i)=><blockquote key={i}><p>{sample.text}</p>{sample.explanation&&<p>{sample.explanation}</p>}</blockquote>)}
    {mark.feedback.length>0&&<details><summary>Lời thoại và dẫn chứng</summary>{mark.feedback.map((block,i)=><p key={i} lang={block.language}>{block.speaker&&block.speaker+' · '}{block.text}</p>)}</details>}
    {mark.outcome==='self_review'&&q.rubric.length>0&&<ul>{q.rubric.map((item,i)=><li key={i}><strong>{item.label}</strong> · {item.text}</li>)}</ul>}
  </div>;
}

function Flashcard({card,answer,pick}:{card:Card;answer?:Answer;pick:(a:Answer)=>void}){
  const [revealed,setRevealed]=useState(false);
  const rating=answer&&'rating' in answer?answer.rating:null;
  return <article class="practice-card">
    <h3 lang="en">{card.term}</h3>
    {card.phonetics.map((sound,i)=><p key={i}>{sound.text}</p>)}
    <button type="button" aria-expanded={revealed} onClick={()=>setRevealed(!revealed)}>{revealed?'Ẩn nghĩa':'Xem nghĩa'}</button>
    {revealed&&<>
      <p>{card.vi.join(', ')}</p>{card.definition&&<p lang="en">{card.definition}</p>}
      {card.examples.map((sample,i)=><p key={i}><span lang="en">{sample.en}</span><br/>{sample.vi}</p>)}
      <div class="practice-actions">
        <button type="button" aria-pressed={rating==='known'} onClick={()=>pick({id:card.id,rating:'known'})}>Đã nhớ</button>
        <button type="button" aria-pressed={rating==='review'} onClick={()=>pick({id:card.id,rating:'review'})}>Cần ôn lại</button>
      </div>
    </>}
  </article>;
}

const answeredWith=(a:Answer)=>'selected' in a?a.selected.length>0:'pairs' in a?a.pairs.length>0:'text' in a?Boolean(a.text.trim()):true;

export default function SqlPractice({data}:{data:Exercise}){
  const [answers,setAnswers]=useState<Record<string,Answer>>({});
  const [at,setAt]=useState(0);
  const [result,setResult]=useState<Result|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const active=useRef<AbortController|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const first=useRef(true);
  useEffect(()=>()=>active.current?.abort(),[]);
  useEffect(()=>{if(first.current){first.current=false;return;}heading.current?.focus();},[at,result]);
  const {questions,cards,set}=data;
  const isCards=set.exercise==='EX-03';
  const total=isCards?cards.length:questions.length;
  const q=questions[at],card=cards[at];
  const pick=(a:Answer)=>{setAnswers(prev=>({...prev,[a.id]:a}));setConfirm(false);};
  const given=Object.values(answers).filter(answeredWith);
  const answered=given.length;
  const required=isCards?cards.length:questions.filter(q=>q.type!=='guided_steps').length;
  const submit=async()=>{
    if(active.current)return;
    const request=new AbortController();
    active.current=request;setBusy(true);setError(false);
    try{
      const response=await fetch('/learner/library/sets/'+set.id+'/submit',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({answers:given}),signal:request.signal,
      });
      if(!response.ok)throw new Error('Submission failed');
      const payload=await response.json() as Result;
      if(!request.signal.aborted)setResult(payload);
    }catch{if(!request.signal.aborted)setError(true);}
    finally{if(!request.signal.aborted)setBusy(false);active.current=null;}
  };
  if(!total)return <p role="status">Bộ này hiện không còn mục nào được phát hành.</p>;
  if(result){
    const known=result.results.filter(x=>x.outcome==='known').length;
    const review=result.results.filter(x=>x.outcome==='review').length;
    return <section class="practice-run">
      <h3 ref={heading} tabIndex={-1}>{isCards?'Đã hoàn thành lượt ôn':'Đã nộp bài'}</h3>
      {isCards?<p>{known} đã nhớ · {review} cần ôn · {total-known-review} chưa đánh dấu</p>:<>
        {result.score.possible>0&&<p>Điểm câu khách quan · <strong>{result.score.awarded}/{result.score.possible}</strong></p>}
        {result.results.some(x=>x.outcome==='self_review')&&<p>Câu tự luận có bài mẫu để bạn đối chiếu.</p>}
        {questions.map((question,i)=>{
          const mark=result.results.find(row=>row.id===question.id);
          return mark&&<details class="practice-card" key={question.id} open={i===0}>
            <summary>Câu {i+1} · {labels[mark.outcome]}</summary>
            <p>{promptOf(question)}</p>
            <Feedback q={question} mark={mark} answer={answers[question.id]}/>
          </details>;
        })}
      </>}
      <button type="button" onClick={()=>{setAnswers({});setAt(0);setResult(null);setConfirm(false);}}>Làm lại</button>
    </section>;
  }
  return <section class="practice-run">
    <p role="status">{isCards?'Thẻ':'Câu'} {at+1} / {total} · {answered} đã {isCards?'đánh dấu':'trả lời'}</p>
    <progress aria-label="Số mục đã trả lời" value={answered} max={Math.max(1,required)}/>
    <h3 ref={heading} tabIndex={-1}>{isCards?'Ôn thẻ từ':'Câu '+(at+1)}</h3>
    {isCards?<Flashcard key={card.id} card={card} answer={answers[card.id]} pick={pick}/>:<article class="practice-card">
      {q.section&&<p class="sql-library-credit">{q.section}</p>}
      {q.instruction&&<p>{q.instruction}</p>}
      {q.promptVi&&<p>{q.promptVi}</p>}
      {q.promptEn&&<p lang="en" class="sql-library-block">{q.promptEn}</p>}
      {q.original&&q.original!==q.promptEn&&<p lang="en" class="sql-library-block">{q.original}</p>}
      {q.passages.length>0&&<details open><summary>Đoạn đọc</summary>{q.passages.map((b,i)=><p key={i} lang={b.language} class="sql-library-block">{b.speaker&&b.speaker+' · '}{b.text}</p>)}</details>}
      {q.audio.map((cue,i)=><Clip key={q.id+cue.id} clip={cue} index={i}/>)}
      <AnswerInput key={q.id} q={q} speaking={set.skill==='speaking'} answer={answers[q.id]} pick={pick}/>
    </article>}
    <div class="practice-footer">
    <nav aria-label={isCards?'Điều hướng thẻ':'Điều hướng câu'}>
      <button type="button" disabled={at===0||busy} onClick={()=>setAt(at-1)}>Quay lại</button>
      <button type="button" disabled={at===total-1||busy} onClick={()=>setAt(at+1)}>Tiếp theo</button>
    </nav>
    {confirm&&<p role="status">Còn {required-answered} mục bỏ trống. Bấm xác nhận để kết thúc lượt này.</p>}
    {error&&<p role="alert">Chưa nộp được. Câu trả lời vẫn còn, bạn có thể thử lại.</p>}
    <button class="practice-submit" type="button" disabled={busy} onClick={()=>{
      if(answered<required&&!confirm){setConfirm(true);return;}void submit();
    }}>{busy?'Đang nộp…':confirm?'Xác nhận nộp':isCards?'Kết thúc ôn':'Nộp bài'}</button>
    </div>
  </section>;
}
