const fs=require('fs');const S=[...require('./extra.js'),...require('./screens.js')];const H=fs.existsSync('heights.json')?JSON.parse(fs.readFileSync('heights.json')):{};for(const s of S){if(H[s.id])[s.h,s.mh]=H[s.id]}const ids=new Set(S.map(s=>s.id));
const FONT='<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Geologica:wght@700;800&family=Golos+Text:wght@400;500;600;700&display=swap" rel="stylesheet">';
fs.mkdirSync('html',{recursive:true});fs.copyFileSync('project/ui.css','html/ui.css');
const dc=(t,body,w,h)=>`<!doctype html>\n<html lang="ru">\n<head>\n<meta charset="utf-8">\n<title>${t}</title>\n<script src="./support.js"></script>\n<link rel="stylesheet" href="./ui.css">\n</head>\n<body>\n<x-dc>\n<helmet>\n${FONT.replace('&family','&amp;family').replace('&display','&amp;display')}\n<style>body{margin:0}</style>\n</helmet>\n${body}\n</x-dc>\n<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w},"height":${h}}}'>\nclass Component extends DCLogic {\nrenderVals() { return {}; }\n}\n</script>\n</body>\n</html>\n`;
const bad=[];for(const s of S){for(const m of s.body.matchAll(/href="(\w+)\.dc\.html"/g))if(!ids.has(m[1]))bad.push(s.id+'→'+m[1]);
const b=`<div class="z">${/data-felt/.test(s.body)?require('./felt.js').defs:''}${s.body}</div>`;
fs.writeFileSync(`project/${s.id}.dc.html`,dc(s.title,b,s.w||1440,s.h));if(!s.single)
fs.writeFileSync(`project/${s.id}-m.dc.html`,dc(s.title+', телефон',b.replace(/href="(\w+)\.dc\.html"/g,'href="$1-m.dc.html"'),390,s.mh));
fs.writeFileSync(`html/${s.id}.html`,`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${s.title}</title>${FONT}<link rel="stylesheet" href="ui.css"><style>body{margin:0}</style></head><body>${b.replace(/(\w+)\.dc\.html/g,'$1.html')}</body></html>`)}
if(bad.length)console.log('BAD LINKS',bad);console.log(S.length);

const PG=[['flow','Путь игрока'],['sys0','Дизайн-система'],['auth','Вход'],['lobby','Лобби и поиск'],['game','Партия: домино'],['nardy','Партия: нарды'],['money','Кошелёк'],['cab','Кабинет'],['felt','Фоны стола'],['sys','Правила и ошибки']];
const boards={},order=[],live=/href="\w/;for(const [pid] of PG){let x=0,y=0,rh=0,n=0;for(const s of S.filter(s=>s.page==pid)){const it=live.test(s.body)&&!s.single;if(n&&n%3==0){x=0;y+=rh+200;rh=0}
const put=(f,t,w,h,fill)=>{boards[f]={x,y,w,h,title:t,page:pid,...(fill?{expand:'fill'}:{}),...(it?{is_interactive:true}:{})};order.push(f);x+=w+80;rh=Math.max(rh,h)};
put(s.id+'.dc.html',s.title,s.w||1440,s.h,s.id!='Flow');if(!s.single)put(s.id+'-m.dc.html',s.title+', телефон',390,s.mh);x+=80;n++}}
fs.writeFileSync('project/canvas.json',JSON.stringify({v:3,createdOnFiles:{v:1,at:new Date().toISOString().slice(0,19)+'Z'},title:'Дизайн: домино и нарды онлайн',launch:{view:'canvas',page:'auth'},pages:PG.map(([id,name])=>({id,name})),boards,order,notes:{},designSystems:[]}));
