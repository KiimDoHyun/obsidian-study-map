// 자동 생성: scripts/port_template.py (원본: 볼트 도구/그래프/template.html). 직접 고치지 않는다.
import * as d3 from 'd3';
export function mountMap(root,DATA,hooks){
const $=id=>root.querySelector('#'+id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let TOC=[],ROOTNAME='보험계약';
/* 갈래 뼈대(정리용 순서 · 이름). 노드 이름 · 내용은 개념 노트(교재 원문)에서 */
let SK=[];
let D,byId,byLabel,adj,concepts,ROOT,NODES=new Map(),ALLN=[],needN=0,ALSO=[];
const short=s=>s.replace(/^PART (\d+) .*/,'PART $1').replace(/^CHAPTER (\d+) .*/,'CH $1');
const pg=n=>parseInt(String(n.page||'').replace(/\D/g,''))||999;
const clean=t=>String(t||'').replace(/\[\[([^\]|]+?)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g,(m,a,b)=>b||a).replace(/\*\*/g,'');

/* ---------- 교재 목차 · 노트 → 나무 ---------- */
function secsOf(src){const out=[];const [p,c,s]=src;const P=TOC.find(x=>x.part===p);if(!P)return out;
 for(const C of P.chapters){if(c&&C.name!==c)continue;if(!C.secs.length)out.push({part:p,ch:C,sec:null});
  for(const S of C.secs){if(s&&S.name!==s)continue;out.push({part:p,ch:C,sec:S})}}return out}
const conceptsIn=(part,ch,sec)=>{const pre=['손해사정이론',part,ch.name].concat(sec?[sec.name]:[]).join('/')+'/';return concepts.filter(n=>n.path.startsWith(pre))};
const itemNo=n=>{const m=n.path.split('/')[4]?.match(/^(\d+)_/);return m?+m[1]:0};
const parentOf=n=>{for(const x of adj.get(n.id)||[])if(x.k==='상위'&&x.dir==='in'){const p=byId.get(x.o);if(p&&p.type==='개념')return p}return null};
const kidsOf=n=>(adj.get(n.id)||[]).filter(x=>x.k==='상위'&&x.dir==='out').map(x=>byId.get(x.o)).filter(x=>x&&x.type==='개념').sort((a,b)=>pg(a)-pg(b)||a.i-b.i);
function node(o){o.kids=o.kids||[];o.kids.forEach(k=>k.up=o);NODES.set(o.key,o);ALLN.push(o);return o}
function cTree(list){const set=new Set(list),seen=new Set();
 const mk=n=>{seen.add(n.id);return node({key:'c-'+n.i,kind:'concept',n,label:n.label,kids:kidsOf(n).filter(k=>set.has(k)&&!seen.has(k.id)).map(mk)})};
 const roots=list.filter(n=>!parentOf(n)||!set.has(parentOf(n))).sort((a,b)=>(b.isItem?1:0)-(a.isItem?1:0)||pg(a)-pg(b));
 const out=roots.filter(r=>!seen.has(r.id)).map(mk);for(const n of list)if(!seen.has(n.id))out.push(mk(n));return out}
function rows(part,ch,sec){const cs=conceptsIn(part,ch,sec),items=sec&&sec.items.length?sec.items:null;
 if(!items)return cs.length?cTree(cs):[node({key:'n-'+(++needN),kind:'need',label:sec?sec.name:ch.name,loc:`${short(part)} › ${short(ch.name)} · ${sec?.page||ch.page}`})];
 return items.flatMap(it=>{const t=cTree(cs.filter(n=>itemNo(n)===it.no));
  if(t.length){t[0].itemNo=it.no;t[0].itemName=it.name;return t}
  return [node({key:'n-'+(++needN),kind:'need',label:`${it.no}항목${it.name?' '+it.name:''}`,sub:it.name?'':'항목 이름 원문 확인 전',loc:`${short(part)} › ${short(ch.name)} › ${sec.name.split(' ')[0]} · ${sec.page}`})]})}
function mkBranch(b){
 if(b.kids)return node({key:'b-'+b.id,kind:'branch',b,label:b.no+' '+b.q,kids:b.kids.map(mkBranch)});
 const secs=b.src.flatMap(secsOf);let kids;
 if(secs.length===1)kids=rows(secs[0].part,secs[0].ch,secs[0].sec);
 else kids=secs.map((s,i)=>node({key:`s-${b.id}-${i}`,kind:'sec',label:s.sec?s.sec.name:s.ch.name,loc:`${short(s.part)} › ${short(s.ch.name)} · ${s.sec?.page||s.ch.page}`,kids:rows(s.part,s.ch,s.sec)}));
 if(b.gap)kids.push(node({key:'n-'+(++needN),kind:'need',label:b.gap,loc:'교재 위치 정보 필요'}));
 const o=node({key:'b-'+b.id,kind:'branch',b,label:b.no+' '+b.q,kids});
 for(const c of b.also||[]){const t=byLabel.get(c);if(t)ALSO.push([o.key,'c-'+t.i])}
 return o}
const tagged=o=>o.kind==='branch'&&o.b.no.length>1||o.kind==='branch'&&o.b.no==='곁';
const nameOf=o=>o.kind==='root'?ROOTNAME:o.kind==='branch'?(tagged(o)?o.b.no+' · '+o.b.q:o.b.no+' '+o.b.q):o.kind==='concept'&&o.itemName?o.itemNo+' '+o.itemName:o.label;

/* ---------- 배치: 고정 방사형 나무 ---------- */
const RAD=d=>d?230+(d-1)*190:0;
function layout(){const leaves=o=>o._lv??(o._lv=o.kids.length?o.kids.reduce((a,k)=>a+leaves(k),0):1);
 const put=(o,a0,a1,d)=>{o.a=(a0+a1)/2;o.d=d;o.r=RAD(d);o.x=o.r*Math.sin(o.a);o.y=-o.r*Math.cos(o.a);if(!o.kids.length)return;
  const w=o.kids.map(k=>d===0?(k.kids.length&&k.b&&k.b.kids?2.6:1):leaves(k)),tw=w.reduce((a,b)=>a+b,0);let s=a0;o.kids.forEach((k,i)=>{const e=s+(a1-a0)*w[i]/tw;put(k,s,e,d+1);s=e})};
 put(ROOT,-Math.PI/10,2*Math.PI-Math.PI/10,0);
 const by=d3.group(ALLN,o=>o.d);for(const [,list] of by){list.sort((a,b)=>a.a-b.a);
  list.forEach((o,i)=>{const p=list[(i-1+list.length)%list.length],n=list[(i+1)%list.length];const g=x=>{let v=Math.abs(x);return Math.min(v,2*Math.PI-v)};o.slot=list.length<2?999:Math.min(g(o.a-p.a),g(n.a-o.a))*o.r})}}
/* ---------- 연결 ---------- */
const relOf=o=>{if(o.kind!=='concept')return [];const out=[];for(const x of adj.get(o.n.id)||[])if(x.k==='관련'){const t=NODES.get('c-'+byId.get(x.o)?.i);if(t&&t!==o.up&&!o.kids.includes(t)&&!out.includes(t))out.push(t)}
 for(const [a,b] of ALSO){if(a===o.key)out.push(NODES.get(b));if(b===o.key)out.push(NODES.get(a))}return out};
function hood(o){const s=new Set([o]);for(let x=o.up;x;x=x.up)s.add(x);o.kids.forEach(k=>s.add(k));relOf(o).forEach(k=>s.add(k));if(o.kind==='branch'||o.kind==='sec'||o.kind==='root')o.kids.forEach(k=>k.kids.forEach(g=>s.add(g)));return s}

/* ---------- 색 ---------- */
let K={};
function readColors(){const p=document.createElement('i');root.appendChild(p);for(const t of ['bg','ink','sub','rule','pale','red','slate','gray','hi','gold']){p.style.color=`var(--${t})`;K[t]=getComputedStyle(p).color}p.remove()}

/* ---------- 상태 ---------- */
let focus=null,facetOpen=-1,hideOn=false,revealed=new Set();
try{hideOn=localStorage.getItem('map.hide')==='1'}catch(e){}

/* ---------- 그리기 ---------- */
const cv=$('cv'),cx=cv.getContext('2d');let W=0,H=0,T=d3.zoomIdentity,dpr=1,hits=[];
const SAN='Pretendard,"Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif',SER='"Noto Serif KR",Georgia,serif';
const sx=o=>T.applyX(o.x),sy=o=>T.applyY(o.y);
function pill(x,y,t,fs,{bg=K.bg,fg=K.ink,bd=K.rule,w=600,align='left',dash=false,pad=6}={}){cx.font=`${w} ${fs}px ${SAN}`;const tw=cx.measureText(t).width,bw=tw+pad*2,bh=fs*1.6;
 const x0=align==='right'?x-bw:align==='center'?x-bw/2:x;cx.beginPath();cx.roundRect(x0,y-bh/2,bw,bh,bh/2);cx.fillStyle=bg;cx.fill();if(bd){cx.setLineDash(dash?[3,3]:[]);cx.strokeStyle=bd;cx.lineWidth=1;cx.stroke();cx.setLineDash([])}
 cx.fillStyle=fg;cx.textBaseline='middle';cx.textAlign='left';cx.fillText(t,x0+pad,y+1);cx.textBaseline='alphabetic';return {x:x0,y:y-bh/2,w:bw,h:bh}}
function wrapLines(t,maxW,fs,w=400){cx.font=`${w} ${fs}px ${SAN}`;const out=[];let line='';const m=x=>cx.measureText(x).width;
 for(const word of String(t).split(' ')){const cand=line?line+' '+word:word;if(m(cand)<=maxW){line=cand;continue}
  if(line)out.push(line);line='';if(m(word)<=maxW){line=word;continue}
  for(const ch of word){if(m(line+ch)>maxW&&line){out.push(line);line=ch}else line+=ch}}
 if(line)out.push(line);return out}
function link(a,b){const ar=a.r,br=b.r,m=(ar+br)/2;const p=[a.x,a.y],c1=[m*Math.sin(a.a),-m*Math.cos(a.a)],c2=[m*Math.sin(b.a),-m*Math.cos(b.a)];
 cx.moveTo(T.applyX(p[0]),T.applyY(p[1]));cx.bezierCurveTo(T.applyX(c1[0]),T.applyY(c1[1]),T.applyX(c2[0]),T.applyY(c2[1]),sx(b),sy(b))}
function arc(a,b){const mx=(a.x+b.x)/2*.55,my=(a.y+b.y)/2*.55;cx.moveTo(sx(a),sy(a));cx.quadraticCurveTo(T.applyX(mx),T.applyY(my),sx(b),sy(b))}
const nodeR=o=>o.kind==='root'?11:o.kind==='branch'?9:o.kind==='sec'?6:o.kind==='need'?5:5+(o.n.exam?1.5:0)+(o.kids.length?1:0);
const isConcealed=o=>hideOn&&focus&&focus!==o&&HOOD.has(o)&&!revealed.has(o.key)&&o!==ROOT&&!isAnc(o,focus);
const isAnc=(a,b)=>{for(let x=b.up;x;x=x.up)if(x===a)return true;return false};
let HOOD=new Set();
function draw(){raf=0;cx.setTransform(dpr,0,0,dpr,0,0);cx.fillStyle=K.bg;cx.fillRect(0,0,W,H);hits=[];
 const dim=!!focus&&focus!==ROOT;
 /* 나무 선 */
 cx.lineWidth=1;cx.strokeStyle=K.rule;cx.globalAlpha=dim?.4:1;cx.beginPath();for(const o of ALLN)if(o.up)link(o.up,o);cx.stroke();cx.globalAlpha=1;
 if(dim){/* 위로 가는 길 + 하위 */cx.strokeStyle=K.ink;cx.lineWidth=2;cx.beginPath();for(let x=focus;x.up;x=x.up)link(x.up,x);cx.stroke();
  cx.strokeStyle=K.slate;cx.lineWidth=1.6;cx.beginPath();focus.kids.forEach(k=>link(focus,k));cx.stroke();
  /* 관련(옆) */cx.setLineDash([6,5]);cx.strokeStyle=K.slate;cx.lineWidth=2;cx.beginPath();relOf(focus).forEach(t=>arc(focus,t));cx.stroke();cx.setLineDash([])}
 /* 지나온 길 */
 /* 노드 */
 for(const o of ALLN){const x=sx(o),y=sy(o);if(x<-40||y<-40||x>W+40||y>H+40)continue;const on=!dim||HOOD.has(o);const r=on?nodeR(o):3;
  cx.globalAlpha=on?1:.22;cx.beginPath();cx.arc(x,y,r,0,7);
  if(o.kind==='need'){cx.fillStyle=K.bg;cx.fill();cx.setLineDash([2,2]);cx.strokeStyle=K.gray;cx.lineWidth=1.2;cx.stroke();cx.setLineDash([])}
  else{cx.fillStyle=o.kind==='concept'?K.slate:o.kind==='sec'?K.bg:K.ink;cx.fill();cx.strokeStyle=o.kind==='sec'?K.ink:o.kind==='concept'&&o.n.exam?K.gold:K.bg;cx.lineWidth=o.kind==='concept'&&o.n.exam?2:1.2;cx.stroke()}
  if(o===focus){cx.beginPath();cx.arc(x,y,r+5,0,7);cx.strokeStyle=K.red;cx.lineWidth=2.5;cx.stroke()}
  cx.globalAlpha=1;hits.push({x,y,r:Math.max(16,r+8),o,kind:'node'})}
 /* 이름: 전체일 땐 갈래만, 고른 뒤엔 이어진 노드만 */
 for(const o of ALLN){const x=sx(o),y=sy(o);if(x<-200||y<-30||x>W+200||y>H+30)continue;
  const show=o===ROOT||(dim?HOOD.has(o):(o.d<=1||o.slot*T.k>=26&&T.k>.9));if(!show||o===focus&&dim)continue;if(dim&&focus.kind==='concept'&&o!==ROOT&&!$('pop').hidden)continue;
  const right=Math.sin(o.a)>=-.05,fs=o.kind==='branch'?14:o.d<=1?15:13,r=nodeR(o)+4,lx=right?x+r:x-r,al=right?'left':'right';
  let t=tagged(o)?o.b.q:nameOf(o);let lx2=lx;
  if(tagged(o)&&!isConcealed(o)){const tb=pill(lx,y,o.b.no==='곁'?'곁가지':o.b.no,12,{bg:K.pale,fg:K.sub,bd:null,w:600,align:al,pad:5});lx2=right?lx+tb.w+5:lx-tb.w-5}
  if(isConcealed(o)){const b=pill(lx,y,'  ?  ',fs,{bg:K.hi,bd:K.gold,align:al});hits.push({...b,o,kind:'reveal'});continue}
  if(o===ROOT){pill(x,y,t,17,{bg:K.ink,fg:K.bg,bd:null,align:'center',pad:10});continue}
  if(o.kind==='need'){pill(lx,y,(t.length>16?t.slice(0,15)+'…':t)+' · 정보 필요',12,{fg:K.sub,bd:K.gray,dash:true,w:400,align:al});continue}
  const mw=o.kind==='branch'&&!dim?(tagged(o)?80:104):170;const lines=wrapLines(t,mw,fs,o.kind==='concept'?500:700).slice(0,2);if(lines.length===2&&wrapLines(t,mw,fs).length>2)lines[1]=lines[1].slice(0,-1)+'…';
  cx.font=`${o.kind==='concept'?500:700} ${fs}px ${o.kind==='branch'?SER:SAN}`;cx.textBaseline='middle';cx.textAlign=al;cx.lineWidth=4;cx.lineJoin='round';
  lines.forEach((l,i)=>{const ly=y+(i-(lines.length-1)/2)*fs*1.25;cx.strokeStyle=K.bg;cx.strokeText(l,lx2,ly);cx.fillStyle=o.kind==='sec'?K.sub:K.ink;cx.fillText(l,lx2,ly)});
  cx.textBaseline='alphabetic';cx.textAlign='left'}
 if(dim)drawFocus();
 offscreen()}
/* 고른 개념: 세부 항목 가지 + 원문 · 문제 버튼 */
function facetsOf(o){if(o.kind!=='concept')return [];const ol=(o.n.outline||[]);const out=[];
 for(const s of ol)for(let i=0;i<s.items.length;i++){const it=s.items[i];if(it.d||!it.label)continue;const sub=[];for(let j=i+1;j<s.items.length&&s.items[j].d;j++)sub.push(clean(s.items[j].text));out.push({label:it.label,text:clean(it.text),sub,point:/시험출제/.test(s.h||'')})}
 if(!out.length)for(const s of ol)if(s.items.length&&s.h&&s.h.trim())out.push({label:s.h.trim(),text:s.items.map(i=>clean((i.label?i.label+' ':'')+i.text)).join(' / '),sub:[]});
 return out}
const conns=o=>[...(o.up?[[o.up,'↑','상위']]:[]),...o.kids.map(k=>[k,'↓','하위']),...relOf(o).map(k=>[k,'↔','관련'])];
let fRect=[];
function drawFocus(){const o=focus,x=sx(o),y=sy(o);fRect=[];
 pill(o.kind==='concept'?Math.max(6,x-14):x,y-nodeR(o)-22,nameOf(o).length>24?nameOf(o).slice(0,23)+'…':nameOf(o),16,{bg:K.ink,fg:K.bg,bd:null,align:o.kind==='concept'?'left':'center',pad:10});
 if(o.kind==='need'){pill(x,y+28,o.loc+(o.sub?' · '+o.sub:''),12.5,{fg:K.sub,bd:K.gray,dash:true,w:400,align:'center'});return}
 if(o.kind!=='concept')return;
 placePop()}
/* 화면 밖으로 이어진 개념: 가장자리에 이름표 */
function offscreen(){if(!focus||focus===ROOT||focus.kind==='concept'&&!$('pop').hidden)return;const x=sx(focus),y=sy(focus);const list=[...(focus.up?[[focus.up,'상위']]:[]),...focus.kids.map(k=>[k,'하위']),...relOf(focus).map(k=>[k,'관련'])];
 const m=30,placed=[];let cnt=0;for(const [t,sym] of list){if(cnt>=7)break;const tx=sx(t),ty=sy(t);if(tx>m&&tx<W-m&&ty>m&&ty<H-m)continue;
  const dx=tx-x,dy=ty-y;let s=Infinity;if(dx)s=Math.min(s,((dx>0?W-m:m)-x)/dx);if(dy)s=Math.min(s,((dy>0?H-m:m)-y)/dy);let px=x+dx*s,py=y+dy*s;
  {const st=py>H/2?-28:28;let g=0;while(g++<12&&placed.some(p=>Math.abs(p[0]-px)<60&&Math.abs(p[1]-py)<26))py+=st}placed.push([px,py]);cnt++;
  const lab=isConcealed(t)?sym+' · ?':sym+' · '+(nameOf(t).length>12?nameOf(t).slice(0,11)+'…':nameOf(t));
  const b=pill(px,py,lab,12.5,{bg:sym==='관련'?K.pale:K.bg,fg:K.slate,bd:K.slate,align:px>W/2?'right':px<W/2-5?'left':'center',dash:sym==='관련'});hits.push({...b,o:t,kind:isConcealed(t)?'reveal':'node'})}}
/* 정보 카드 */
function placePop(){const p=$('pop');if(p.hidden||!focus||focus.kind!=='concept')return;const y=sy(focus);const top=Math.max(8,Math.min(H-220,y+24));p.style.top=top+'px';p.style.maxHeight=(H-top-10)+'px'}
let popView='main';
/* 옵시디언 플러그인 안에서는 hooks가 들어옴: 카드 안에 실제 노트를 그리고(renderNote) · 노트를 열 수 있음(openNote). 브라우저 페이지에서는 null (기준.md 3.4 · 8) */
const HK=(typeof hooks!=='undefined'&&hooks&&hooks.renderNote)?hooks:null;
function readerHTML(n,what){const rel=t=>(adj.get(n.id)||[]).filter(x=>x.k===t).map(x=>byId.get(x.o)).filter(Boolean);
 if(what==='src')return rel('등장').sort((a,b)=>pg(a)-pg(b)).map(p=>`<details class="blk" open><summary>${esc(p.label)} <small class="cloc">${esc(p.date||'')}</small></summary><div class="src">${srcText(p.text||'')}</div></details>`).join('');
 return rel('기출').map(q=>`<details class="blk"><summary>${esc(q.label||q.id)}<small class="cloc">${q.book?'교재 평가문제':'기출'}</small></summary><div><div class="q">${esc((q.q||'').replace(/\n---\s*$/,''))}</div>${q.answer?`<details class="ans"><summary>정답 보기</summary>${esc(q.answer)}</details>`:''}</div></details>`).join('')}
function popRender(view){const p=$('pop'),o=focus;if(!o||o.kind!=='concept'){p.hidden=true;return}popView=view||'main';
 const n=o.n,parts=n.path.split('/'),fs=facetsOf(o),cn=conns(o),cnt=k=>cn.filter(c=>c[2]===k).length;
 const pages=(adj.get(n.id)||[]).filter(x=>x.k==='등장').length,qs=(adj.get(n.id)||[]).filter(x=>x.k==='기출').length;
 const body=f=>`${f.text?`<p>${esc(f.text)}</p>`:''}${f.sub.map(x=>`<p class="s">${/^→/.test(x)?'':'· '}${esc(x)}</p>`).join('')}`;
 const sub=popView!=='main',label={src:'원문',q:'문제',note:'노트',rev:'복습',wrong:'오답'}[popView];const revs=(adj.get(n.id)||[]).filter(x=>x.k==='복습').length;
 const head=`<div class="ph">${sub?'<button class="bk">‹ 돌아가기</button>':''}<div><div class="k">${sub?esc(label)+' · ':'개념 · '}${esc(short(parts[1]))} › ${esc(short(parts[2]))} · ${esc(n.page||'')}</div><h2>${esc(nameOf(o))}</h2></div>${n.exam&&!sub?`<span class="ex">기출 ${esc(n.exam)}회</span>`:''}<button class="x" aria-label="카드 닫기">✕</button>__FOOT__</div>`;
 const foot=HK?`<div class="pf">${sub?'<button data-r="main">개념 카드</button>':''}<button data-r="note" class="${popView==='note'?'on':''}">노트</button>${pages?`<button data-r="src" class="${popView==='src'?'on':''}">원문 ${pages}</button>`:''}${revs?`<button data-r="rev" class="${popView==='rev'?'on':''}">복습 ${revs}</button>`:''}${qs?`<button data-r="q" class="${popView==='q'?'on':''}">문제 ${qs}</button>`:''}${n.wrong?`<button data-r="wrong" class="${popView==='wrong'?'on':''}">오답 ${esc(n.wrong)}</button>`:''}</div>`:(pages||qs)?`<div class="pf">${sub?'<button data-r="main">개념 카드</button>':''}${pages?`<button data-r="src" class="${popView==='src'?'on':''}">원문 ${pages}</button>`:''}${qs?`<button data-r="q" class="${popView==='q'?'on':''}">문제 ${qs}</button>`:''}</div>`:'';
 let mid;
 if(sub&&HK){const rel=k=>(adj.get(n.id)||[]).filter(x=>x.k===k).map(x=>byId.get(x.o)).filter(Boolean);
  const items=popView==='note'?[n]:popView==='src'?rel('등장').sort((a,b)=>pg(a)-pg(b)):popView==='rev'?rel('복습'):popView==='q'?rel('기출'):[];
  mid=`<div class="sec rd">${popView==='wrong'?'<div class="nbb nbw"></div>':items.map(x=>`<section class="nb"><div class="nbh"><b>${esc(x.type==='개념'?x.label:x.label||x.id)}</b>${x.date?`<span class="cloc">${esc(x.date)}</span>`:''}<button class="op" data-open="${esc(x.id)}">열기</button></div><div class="nbb" data-id="${esc(x.id)}"></div></section>`).join('')}</div>`}
 else if(sub)mid=`<div class="sec rd">${readerHTML(n,popView)}</div>`;
 else mid=`${n.abstract?`<p class="one">${esc(clean(n.abstract))}</p>`:''}
 <div class="st"><div><b>${fs.length}</b><span>세부 항목</span></div><div><b>${cnt('하위')}</b><span>하위 개념</span></div><div><b>${cnt('관련')}</b><span>관련 개념</span></div><div class="${n.exam?'gold':''}"><b>${esc(n.exam||0)}</b><span>기출</span></div></div>
 ${fs.length?`<div class="sec"><p class="sh"><span>세부 항목${hideOn?' · 떠올린 뒤 펼쳐 보기':''}</span><button class="all">${hideOn?'모두 펼치기':'모두 접기'}</button></p>${fs.map(f=>`<details ${hideOn?'':'open'} class="${/위반|예외|주의/.test(f.label)?'warn':''} ${f.point?'pt':''}"><summary>${esc(f.label)}</summary><div>${body(f)||'<p class="s">(내용 없음)</p>'}</div></details>`).join('')}${n.table?`<div class="tbl">${mdTable(n.table)}</div>`:''}</div>`:''}
 ${['상위','하위','관련'].map(k=>{const g=cn.filter(c=>c[2]===k);return g.length?`<div class="sec"><p>${k} 개념</p><div class="cn">${g.map(([t])=>{const hid=isConcealed(t);return `<button data-k="${esc(t.key)}" class="${k==='상위'?'up':k==='관련'?'rel':''} ${hid?'q':''}">${hid?'?':esc(nameOf(t))}</button>`}).join('')}</div></div>`:''}).join('')}`;
 p.innerHTML=head.replace('__FOOT__',foot)+mid+'<div class="end"></div>';
 if(HK&&sub){p.querySelectorAll('.nbb[data-id]').forEach(el=>HK.renderNote(el.dataset.id,el));const w=p.querySelector('.nbw');if(w)HK.renderWrong(n.id,w);p.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>HK.openNote(b.dataset.open))}
 p.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{const t=NODES.get(b.dataset.k);if(isConcealed(t)){revealed.add(t.key);popRender();redraw();return}fly(t)});
 {const ab=p.querySelector('.all');if(ab){const ds=[...p.querySelectorAll('.sec details')];const sync=()=>{ab.textContent=ds.every(d=>d.open)?'모두 접기':'모두 펼치기'};
  ab.onclick=()=>{const open=!ds.every(d=>d.open);ds.forEach(d=>d.open=open);sync()};ds.forEach(d=>d.addEventListener('toggle',sync));sync()}}
 p.querySelector('.x').onclick=()=>{p.hidden=true;$('hint').hidden=false;$('hint').textContent='개념 노드를 다시 누르면 카드가 열려요';redraw()};
 const bk=p.querySelector('.bk');if(bk)bk.onclick=()=>popRender('main');
 p.querySelectorAll('[data-r]').forEach(b=>b.onclick=()=>popRender(b.dataset.r));
 p.hidden=false;p.scrollTop=0;placePop()}
let raf=0;const redraw=()=>{if(!raf)raf=requestAnimationFrame(draw)};

/* ---------- 확대 · 이동 ---------- */
const zoom=d3.zoom().scaleExtent([.12,8]).on('zoom',e=>{T=e.transform;redraw()});
const sel=d3.select(cv).call(zoom).on('dblclick.zoom',null);
const still=matchMedia('(prefers-reduced-motion:reduce)');
function viewFor(o){if(o===ROOT){const r=RAD(1)+205,k=Math.min(W,H)/(2*r);return d3.zoomIdentity.translate(W/2,H/2).scale(k)}
 const pts=[o,o.up,...o.kids].filter(Boolean);if(o.kind!=='concept')o.kids.forEach(k=>pts.push(...k.kids));
 const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),bw=Math.max(...xs)-Math.min(...xs)+80,bh=Math.max(...ys)-Math.min(...ys)+80;
 let k=Math.min(W/bw,H/bh);k=o.kind==='concept'?Math.max(1.4,Math.min(k,3)):Math.max(.5,Math.min(k,2.4));
 if(o.kind==='concept'){k=1.5;return d3.zoomIdentity.translate(W*.14-k*o.x,Math.max(70,H*.16)-k*o.y).scale(k)}
 const cxw=(Math.max(...xs)+Math.min(...xs))/2,cyw=(Math.max(...ys)+Math.min(...ys))/2;
 return d3.zoomIdentity.translate(W/2-k*cxw,H/2-k*cyw).scale(k)}
function fly(o,push=true){if(!o)return;focus=o;facetOpen=-1;HOOD=hood(o);
 const t=viewFor(o);if(still.matches)sel.call(zoom.transform,t);else sel.transition().duration(450).ease(d3.easeCubicOut).call(zoom.transform,t);
 crumbs();popRender();redraw();hint();if(hooks&&hooks.onFocus)hooks.onFocus(o.key);}
cv.addEventListener('click',e=>{const r=cv.getBoundingClientRect(),px=e.clientX-r.left,py=e.clientY-r.top;
 {let best=null,bd=1e9;for(const h of hits)if(h.kind==='node'&&h.r){const d=Math.hypot(px-h.x,py-h.y);if(d<=h.r&&d<bd){bd=d;best=h}}
  const rect=hits.slice().reverse().find(h=>!(h.kind==='node'&&h.r)&&px>=h.x&&px<=h.x+h.w&&py>=h.y&&py<=h.y+h.h);
  var cand=rect?[rect]:best?[best]:[]}
 for(let i=cand.length-1;i>=0;i--){const h=cand[i];const inside=h.kind==='node'&&h.r?Math.hypot(px-h.x,py-h.y)<=h.r:(px>=h.x&&px<=h.x+h.w&&py>=h.y&&py<=h.y+h.h);if(!inside)continue;
  if(h.kind==='bubble'){facetOpen=-1;redraw();return}
  if(h.kind==='reveal'){revealed.add(h.o.key);redraw();return}
  if(h.kind==='revealF'){revealed.add(h.o.key+'#'+h.i);facetOpen=h.i;redraw();return}
  if(h.kind==='facet'){facetOpen=facetOpen===h.i?-1:h.i;redraw();return}
  if(h.kind==='node'){if(isConcealed(h.o)){revealed.add(h.o.key);redraw();return}if(h.o===focus&&focus.kind==='concept'){popRender();hint();redraw();return}fly(h.o);return}}
 if(facetOpen>=0){facetOpen=-1;redraw()}});

/* ---------- 브레드크럼 · 도구 ---------- */
function crumbs(){const p=[];for(let x=focus;x;x=x.up)p.unshift(x);
 $('bc').innerHTML=p.map((x,i)=>`${i?'<i>›</i>':''}<button data-k="${esc(x.key)}" class="${x===focus?'cur':''}" ${x===focus?'aria-current="location"':''}>${esc(nameOf(x))}</button>`).join('');
 $('bc').querySelectorAll('button').forEach(b=>b.onclick=()=>fly(NODES.get(b.dataset.k)));$('bc').scrollLeft=$('bc').scrollWidth;$('up').disabled=!focus.up}
function hint(){const o=focus;$('hint').hidden=o!==ROOT;$('hint').textContent=o===ROOT?'노드를 누르면 확대되고 이어진 개념이 강조돼요':o.kind==='concept'?'개념 노드를 다시 누르면 카드가 열려요':'안쪽 노드를 누르면 더 들어가요'}
$('up').onclick=()=>{if(focus.up)fly(focus.up)};$('home').onclick=()=>fly(ROOT);
const setT=(el,v)=>el.setAttribute('aria-pressed',v);
$('hide').onclick=()=>{hideOn=!hideOn;revealed.clear();setT($('hide'),hideOn);try{localStorage.setItem('map.hide',hideOn?'1':'0')}catch(e){}hint();popRender();redraw()};

/* ---------- 노트 글 그리기 (이스케이프 뒤 표시만 되살림, 기준.md 5) ---------- */
function md(s){return esc(s).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/\[\[([^\]|]+?)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g,(m,a,b)=>b||a)}
function mdTable(t){const rows=t.trim().split('\n').filter(l=>!/^\|\s*-/.test(l)).map(l=>l.replace(/^\||\|$/g,'').split('|'));if(!rows.length)return'';
 return `<div class="tw"><table><tr>${rows[0].map(c=>`<th>${md(c.trim())}</th>`).join('')}</tr>${rows.slice(1).map(r=>`<tr>${r.map(c=>`<td>${md(c.trim())}</td>`).join('')}</tr>`).join('')}</table></div>`}
function srcText(t){const allow=s=>s.replace(/&lt;(\/?)(u|mark|sup)&gt;/g,'<$1$2>');let h='';
 for(const raw of t.split('\n')){const l=raw.trimEnd();
  if(!l||/^# |^---|^!\[\[|^## 원본 사진|^> 📝|^> 인쇄된/.test(l))continue;
  if(/^#{2,5} /.test(l)){h+=`<h4>${esc(l.replace(/^#+ /,''))}</h4>`;continue}
  if(/^개념: /.test(l)){h+=`<p class="cloc">${md(l)}</p>`;continue}
  if(/^> \[!(memo|warning|note|info)\]/.test(l)){h+=`<div class="memo">${esc(l.replace(/^> \[!\w+\]-?\s*/,''))}`;continue}
  if(/^> \[!tip\]/.test(l)){h+=`<div class="tip"><b>${esc(l.replace(/^> \[!tip\]\s*/,''))}</b>`;continue}
  if(/^>/.test(l)){h+=`<br>${allow(md(l.replace(/^>\s?/,'')))}`;continue}
  h+=`<p>${allow(md(l))}</p>`}
 return h.replace(/(<div class="(memo|tip)">[^]*?)(?=<p>|<h4>|<div class=|$)/g,'$1</div>')}

/* ---------- 검토용 손잡이 (기준.md 6, 읽기 · 이동만) ---------- */
root.studyMap={ready:false,
 state:()=>({focus:focus&&focus.key,kind:focus&&focus.kind,card:!$('pop').hidden,cardView:popView,crumbs:[...$('bc').querySelectorAll('button')].map(b=>b.textContent),hide:hideOn,k:T.k}),
 pos:key=>{const o=NODES.get(key),r=cv.getBoundingClientRect();return o?{x:r.left+sx(o),y:r.top+sy(o),wx:o.x,wy:o.y}:null},
 keys:()=>ALLN.map(o=>({key:o.key,kind:o.kind,name:nameOf(o),id:o.n?o.n.id:null,up:o.up?o.up.key:null,d:o.d})),
 branches:()=>ROOT.kids.map(o=>o.key)};
/* ---------- 시작 ---------- */
function size(){const r=$('stage').getBoundingClientRect();W=r.width;H=r.height;dpr=devicePixelRatio||1;cv.width=W*dpr;cv.height=H*dpr;redraw()}
const smRO=new ResizeObserver(()=>{size();if(ROOT&&focus)sel.call(zoom.transform,viewFor(focus))});smRO.observe(root);root.smCleanup=()=>smRO.disconnect();
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>{readColors();redraw()});
const smMO=new MutationObserver(()=>{readColors();redraw()});smMO.observe(document.body,{attributes:true,attributeFilter:['class']});const smCl0=root.smCleanup;root.smCleanup=()=>{smCl0&&smCl0();smMO.disconnect()};
(async()=>{try{
 D=DATA;
 TOC=D.toc||[];SK=(D.skeleton&&D.skeleton['갈래'])||[];ROOTNAME=(D.skeleton&&D.skeleton.root)||'보험계약';
 D.nodes.forEach((n,i)=>n.i=i);byId=new Map(D.nodes.map(n=>[n.id,n]));
 concepts=D.nodes.filter(n=>n.type==='개념');byLabel=new Map(concepts.map(n=>[n.label,n]));
 adj=new Map();for(const e of D.edges){(adj.get(e.s)||adj.set(e.s,[]).get(e.s)).push({o:e.t,k:e.k,dir:'out'});(adj.get(e.t)||adj.set(e.t,[]).get(e.t)).push({o:e.s,k:e.k,dir:'in'})}
 size();readColors();
 ROOT=node({key:'root',kind:'root',label:ROOTNAME,kids:SK.map(mkBranch)});layout();
 setT($('hide'),hideOn);
 $('msg').remove();
 focus=ROOT;HOOD=hood(ROOT);sel.call(zoom.transform,viewFor(ROOT));crumbs();hint();
 const start=NODES.get((hooks&&hooks.startKey)||'');if(start&&start!==ROOT)setTimeout(()=>fly(start,false),250);
 if(document.fonts)document.fonts.ready.then(redraw);
 root.studyMap.ready=true;
}catch(e){$('msg').textContent='지도 데이터를 불러오지 못했어요. 새로고침해 주세요.';console.error(e)}})();
}
