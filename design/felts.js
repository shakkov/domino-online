// Фоны стола: каталог, цвета, рисунок. node felt.js переписывает блок FELTS в ui.css
// цвета: [стол, панели, реплика, подписи, поле, бортик, тень доски, светлый пункт, тёмный пункт, рамка поля ввода]
const F=[
['dusk','Сумерки',0,['#222D3F','#182131','#3A4A63','#C6D0E0','#33435B','#29374C','#0F1622','#93A4BF','#1E2939','#7C8DA8']],
['cobalt','Кобальт',0,['#1A2FB0','#14248C','#3D55DB','#CFD6FF','#2440CE','#1F38BE','#0E1747','#A9B6F5','#14248C','#8292F0']],
['felt','Сукно',300,['#173A2F','#102A22','#2B5A4A','#C5DCD1','#245241','#1C4436','#0A1B16','#8FB5A2','#143529','#71A08B']],
['asphalt','Асфальт',300,['#2B2D31','#1F2124','#484B52','#D0D3D9','#3E4147','#33363B','#121315','#A4A8B0','#25272B','#8D919A']],
['walnut','Орех',600,['#37281F','#291D16','#5D4637','#E3D3C6','#503B2E','#432F24','#170F0B','#BBA08C','#33241B','#A28A78']],
['plum','Слива',600,['#35223E','#281930','#593C67','#E0D1E7','#4A3057','#3E2849','#170E1C','#B69CC2','#2E1D37','#9C80A9']],
['sea','Море',1200,['#0F3741','#0A2931','#215662','#C1DCE1','#1B4E5B','#15424D','#06191E','#87B3BC','#0F343E','#6B9DA7']],
['carpet','Ковёр',1200,['#27253D','#1C1B2D','#48456A','#D8D4E6','#393656','#2F2C48','#100F1B','#B3A7B8','#211F35','#8B86A8']]];
let q=7;const rn=()=>(q=q*16807%2147483647)/2147483647;const w=(o,d,s=1.5)=>`<path d="${d}" fill="none" stroke="#fff" stroke-opacity="${o}" stroke-width="${s}"/>`,k=(o,d,s=2)=>w(o,d,s).replace('#fff','#000');
// рисунок: [ширина, высота, содержимое]. Без рисунка у «Сумерек», у «Кобальта» доски
const TX={
cobalt:[96,96,k(.2,'M0 1H96')],
felt:[8,8,`<g fill="#fff" fill-opacity=".05"><rect x="0" y="0" width="2" height="2"/><rect x="4" y="4" width="2" height="2"/></g><g fill="#000" fill-opacity=".08"><rect x="4" y="0" width="2" height="2"/><rect x="0" y="4" width="2" height="2"/></g>`],
asphalt:[120,120,[...Array(70)].map((_,i)=>`<circle cx="${(3+rn()*114).toFixed(1)}" cy="${(3+rn()*114).toFixed(1)}" r="${(.7+rn()*1.1).toFixed(1)}" fill="${i%2?'#fff':'#000'}" fill-opacity="${i%2?.09:.22}"/>`).join('')],
walnut:[320,96,k(.32,'M0 1H320',2.5)+k(.16,'M0 20C60 14 100 28 160 22S260 14 320 20M0 40C80 48 110 34 170 42S270 46 320 40M0 78C70 72 120 84 180 76S260 74 320 78',2)+w(.045,'M0 30C70 24 110 38 170 32S260 26 320 30M0 60C60 66 120 50 170 60S270 66 320 60',2)+k(.14,'M210 60c14-9 36-9 48 0c-12 8-34 8-48 0z',2)],
plum:[56,56,w(.07,'M0 28L28 0L56 28L28 56Z')+`<g fill="#fff" fill-opacity=".13"><circle cx="28" cy="0" r="2"/><circle cx="28" cy="56" r="2"/><circle cx="0" cy="28" r="2"/><circle cx="56" cy="28" r="2"/></g>`],
sea:[64,32,w(.09,'M0 32A32 32 0 0 1 64 32M12 32A20 20 0 0 1 52 32M24 32A8 8 0 0 1 40 32M-32 16A32 32 0 0 1 32 16M32 16A32 32 0 0 1 96 16M-20 16A20 20 0 0 1 20 16M44 16A20 20 0 0 1 84 16',1.5)],
carpet:[80,80,w(.1,'M40 6L74 40L40 74L6 40Z',2)+w(.08,'M40 20L60 40L40 60L20 40Z',2)+`<g fill="#E8A08C" fill-opacity=".2"><path d="M40 31L49 40L40 49L31 40Z"/><path d="M0 -9L9 0L0 9L-9 0ZM80 -9L89 0L80 9L71 0ZM0 71L9 80L0 89L-9 80ZM80 71L89 80L80 89L71 80Z"/></g>`]};
const defs=`<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${Object.entries(TX).filter(([i])=>i!='cobalt').map(([i,[a,b,s]])=>`<pattern id="fx-${i}" width="${a}" height="${b}" patternUnits="userSpaceOnUse">${s}</pattern>`).join('')}</defs></svg>`;
const uri=([a,b,s])=>`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${a}" height="${b}">${s}</svg>`).replace(/%20/g,' ').replace(/%3D/g,'=').replace(/%2F/g,'/').replace(/%22/g,"'").replace(/%3A/g,':')}")`;
const N=['--table','--table-2','--table-3','--gs','--gf','--gr','--ge','--gl','--gd','--gi'];
const css='/* FELTS: сгенерировано felt.js */\n'+F.map(([id,,,c])=>`.z [data-felt="${id}"]{${N.map((n,i)=>n+':'+c[i]).join(';')};--gx:${TX[id]?uri(TX[id]):'none'};--gp:${TX[id]&&id!='cobalt'?`url(#fx-${id})`:'none'}}`).join('\n')+'\n/* /FELTS */';
module.exports={F,defs,css};
if(require.main===module){const fs=require('fs'),p='project/ui.css';let t=fs.readFileSync(p,'utf8');t=/\/\* FELTS/.test(t)?t.replace(/\/\* FELTS[\s\S]*\/\* \/FELTS \*\//,()=>css):t.replace('/* Партия */',()=>css+'\n/* Партия */');fs.writeFileSync(p,t);
const L=h=>{const v=[1,3,5].map(i=>parseInt(h.substr(i,2),16)/255).map(x=>x<=.03928?x/12.92:((x+.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2]},C=(a,b)=>{a=L(a);b=L(b);return((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(1)};
console.log('фон      подп/стол подп/панель белый/реплика белый/поле красный/поле красный/свет красный/тёмн жёлт/свет белый/свет рамка/стол');
for(const[id,,,c]of F)console.log(id.padEnd(9),C(c[3],c[0]),C(c[3],c[1]),C('#ffffff',c[2]),C('#ffffff',c[4]),C('#CB2E16',c[4]),C('#CB2E16',c[7]),C('#CB2E16',c[8]),C('#FFB81C',c[7]),C('#ffffff',c[7]),C(c[9],c[0]))}
