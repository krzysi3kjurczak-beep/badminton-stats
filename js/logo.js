// Logo na górnym pasku: po kliknięciu lotka odlatuje i wraca, a paski zamieniają się w wir (v470).
(() => {
const box = document.querySelector('.top-bar__logo'), btn = document.getElementById('home-btn');
if (!box || !btn) return;
const S='<path fill="#f4f7f9" fill-rule="evenodd" d="M448 254C458 336 474 417 497 498C503 493 510 489 516 484C482 338 474 254 478 102C479 68 478 34 483 1C455 13 431 31 419 60C416 69 413 79 412 89C411 119 421 195 431 223C435 234 441 244 448 254ZM316 19C328 194 386 360 450 525C456 522 462 519 468 515C441 449 416 381 399 312C404 297 407 284 408 269C409 243 401 88 395 68C394 61 391 54 387 49C372 28 340 23 316 19ZM237 46C214 68 190 97 190 130C189 175 244 307 275 342C284 353 294 359 307 364C340 425 371 486 406 545C413 542 420 540 426 536C395 475 364 414 337 351C344 334 346 318 345 300C344 266 312 112 297 85C284 63 261 51 237 46ZM234 63C260 159 289 253 318 348C274 245 252 173 234 63ZM240 378C279 440 321 499 363 560C370 558 377 555 384 554C342 490 297 426 261 359C233 307 212 252 190 197C176 163 159 130 145 95C128 118 106 146 104 177C102 217 176 327 206 356C216 365 227 372 240 378ZM1 192C48 264 98 334 154 400C204 459 257 515 308 573C316 571 324 569 333 567C282 504 230 442 177 380C175 370 173 361 169 351C160 325 100 210 80 197C59 183 25 186 1 192ZM319 590C332 616 345 642 367 662C435 721 567 685 556 583C554 554 534 529 522 503C465 554 394 582 319 590ZM365 599C394 649 429 670 486 675C422 685 374 659 342 603C349 600 357 600 365 599Z"/>';
const T='<path fill="#f4f7f9" d="M187 454C120 558 110 660 233 724C137 647 146 576 211 480C203 472 195 463 187 454Z"/><path fill="url(#logo-grad)" fill-rule="evenodd" d="M656 264C676 297 699 328 708 366C772 645 276 921 103 702C42 625 69 538 107 458C57 545 9 650 77 741C280 1013 868 650 738 359C720 318 689 294 656 264Z"/><path fill="#16e27a" fill-rule="evenodd" d="M494 294C495 306 495 318 497 330C618 363 650 434 620 552C684 416 641 326 494 294ZM13 778C29 812 40 841 63 869C196 1033 455 1024 626 934C680 905 723 866 767 823C600 941 406 1005 206 935C152 916 96 886 59 843C43 825 23 793 13 778Z"/><path fill="#14d6fa" fill-rule="evenodd" d="M810 567C779 628 744 681 694 728C545 866 248 951 91 780C57 742 40 696 21 650C26 690 27 730 44 768C148 995 499 920 652 794C727 732 775 657 810 567Z"/>';
const MS=800,D=Math.PI/180,AX=67,ux=Math.cos(AX*D),uy=Math.sin(AX*D),cl=x=>Math.max(0,Math.min(1,x)),ease=x=>x<.5?2*x*x:1-(-2*x+2)**2/2;

// Logo w spoczynku jest tym samym rysunkiem co w ruchu — dzięki temu nic nie „przeskakuje” na końcu.
const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
svg.setAttribute('viewBox','-142 -24 1041 1041');svg.setAttribute('width','40');svg.setAttribute('height','40');svg.setAttribute('class','top-bar__logo top-bar__logo--svg');svg.setAttribute('aria-hidden','true');
const gradient=id=>`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="440" y1="800" x2="600" y2="700"><stop offset="0" stop-color="#f4f7f9"/><stop offset="1" stop-color="#16e27a"/></linearGradient>`;
svg.innerHTML=`<defs>${gradient('logo-grad')}${gradient('logo-grad-move')}</defs><g>${T}${S}</g><g></g>`;
const grad=svg.querySelector('#logo-grad-move'),stop=grad.lastElementChild,art=svg.lastElementChild,rest=art.previousElementSibling;
box.replaceWith(svg);

// Każdy pasek ma swoją smugę. Kształt przelewa się: pasek -> smuga -> ten sam pasek, a ruch to jeden obrót po pochylonej elipsie.
const TILT=-24,CX=392,CY=655,FLAT=.69,N=110,ct=Math.cos(TILT*D),sn=Math.sin(TILT*D);
const PARTS=[...T.matchAll(/<path fill="([^"]+)"(?: fill-rule="evenodd")? d="([^"]+)"/g)].flatMap(m=>m[2].match(/M[^Z]*Z/g).map(d=>({fill:m[1],d})));
// kolejność w logo: mały biały, duży biało-zielony, zielony górny, zielony dolny, niebieski
const RING=[{rx:205,w:30,len:150,d:.06},{rx:285,w:62,len:215,d:0},{rx:408,w:34,len:120,d:.05},{rx:408,w:46,len:200,d:.05},{rx:350,w:46,len:190,d:.025}];
const toPol=([x,y])=>{x-=CX;y-=CY;const u=x*ct+y*sn,v=(-x*sn+y*ct)/FLAT;return[Math.atan2(v,u)/D,Math.hypot(u,v)]};
const unwrap=q=>{for(let i=1;i<q.length;i++){while(q[i][0]-q[i-1][0]>180)q[i][0]-=360;while(q[i][0]-q[i-1][0]<-180)q[i][0]+=360}return q};
const resample=q=>{const L=[0];for(let i=1;i<q.length;i++)L.push(L[i-1]+Math.hypot((q[i][0]-q[i-1][0])*D*q[i][1],q[i][1]-q[i-1][1]));const r=[];let j=1;for(let i=0;i<=N;i++){const s=L[L.length-1]*i/N;while(j<q.length-1&&L[j]<s)j++;const f=L[j]>L[j-1]?cl((s-L[j-1])/(L[j]-L[j-1])):0;r.push([q[j-1][0]+(q[j][0]-q[j-1][0])*f,q[j-1][1]+(q[j][1]-q[j-1][1])*f])}return r};
const prepare=()=>PARTS.forEach((P,i)=>{const n=P.d.match(/-?[\d.]+/g).map(Number),pts=[[n[0],n[1]]];
 for(let k=2;k+5<n.length;k+=6){const a=pts[pts.length-1],b=[n[k],n[k+1]],c=[n[k+2],n[k+3]],e=[n[k+4],n[k+5]];for(let j=1;j<=30;j++){const t=j/30,u=1-t;pts.push([0,1].map(z=>u*u*u*a[z]+3*u*u*t*b[z]+3*u*t*t*c[z]+t*t*t*e[z]))}}
 let q=unwrap(pts.map(toPol)).slice(0,-1),lo=0,hi=0;q.forEach((v,j)=>{if(v[0]<q[lo][0])lo=j;if(v[0]>q[hi][0])hi=j});
 const go=(f,t,s)=>{const r=[];for(let j=f;;j=(j+s+q.length)%q.length){r.push(q[j]);if(j===t)return r}};
 let s1=resample(go(lo,hi,1)),s2=resample(go(lo,hi,-1));const m=s=>s.reduce((a,v)=>a+v[1],0);if(m(s1)<m(s2))[s1,s2]=[s2,s1];
 const R=RING[i],mid=(q[lo][0]+q[hi][0])/2,o=[],z=[];
 for(let j=0;j<=N;j++){const t=j/N,th=mid-R.len/2+R.len*t,w=R.w*Math.sin(Math.PI*Math.min(1,t*.96+.02))**.8*(.35+.65*t)/2,c=Math.cos(th*D),s=Math.sin(th*D),ry=R.rx*FLAT,L=Math.hypot(c/R.rx,s/ry),nx=c/R.rx/L,ny=s/ry/L,x=R.rx*c,y=ry*s,pol=(a,b)=>{let A=Math.atan2(b/FLAT,a)/D;while(A-th>180)A-=360;while(A-th<-180)A+=360;return[A,Math.hypot(a,b/FLAT)]};o.push(pol(x+nx*w,y+ny*w));z.push(pol(x-nx*w,y-ny*w))}
 P.from=[...s1,...s2.reverse()];P.to=[...o,...z.reverse()]});
const sm=x=>{x=cl(x);return x*x*x*(x*(6*x-15)+10)};
let turnBig=0,morphBig=0;
function vortex(p){return PARTS.map((P,i)=>{const R=RING[i],q=cl((p-R.d)/.94),e=ease(q),t=-360*e,m=sm(q/.30)*(1-sm((q-.52)/.48));if(i===1){turnBig=t;morphBig=m}
 return `<path fill="${P.fill.replace('grad','grad-move')}" d="M${P.from.map((a,j)=>{const b=P.to[j],A=(a[0]+(b[0]-a[0])*m+t)*D,r=a[1]+(b[1]-a[1])*m,u=r*Math.cos(A),v=r*Math.sin(A)*FLAT;return (CX+u*ct-v*sn).toFixed(1)+' '+(CY+u*sn+v*ct).toFixed(1)}).join('L')}Z"/>`}).join('')}
// lotka: [x, y, obrót, wydłużenie, krycie]
const sh=([x,y,r,st=1,op=1])=>`<g opacity="${op}" transform="translate(${x} ${y}) rotate(${r} 330 330) translate(330 330) rotate(${AX}) scale(${st} ${1/Math.sqrt(st)}) rotate(${-AX}) translate(-330 -330)">${S}</g>`;
const track=P=>{const B=t=>{const u=1-t;return[0,1].map(i=>u*u*u*P[0][i]+3*u*u*t*P[1][i]+3*u*t*t*P[2][i]+t*t*t*P[3][i])},pts=[];let L=0,q=B(0);for(let i=0;i<=240;i++){const c=B(i/240);L+=Math.hypot(c[0]-q[0],c[1]-q[1]);pts.push([L,c]);q=c}
 return f=>{const s=cl(f)*L;let i=pts.findIndex(x=>x[0]>=s);i=Math.max(1,i<0?240:i);const [l0,a]=pts[i-1],[l1,b]=pts[i],m=l1>l0?(s-l0)/(l1-l0):0,j=pts[Math.max(0,i-4)][1],k=pts[Math.min(240,i+3)][1];return[a[0]+(b[0]-a[0])*m,a[1]+(b[1]-a[1])*m,Math.atan2(k[1]-j[1],k[0]-j[0])/D]}};
const norm=a=>((a+180)%360+360)%360-180;
const OUT=track([[0,0],[ux*300,uy*300],[760,330],[1750,-2300]]),BACK=track([[-2100,-1000],[-1250,-1350],[-ux*820,-uy*820],[0,0]]);
const A=p=>{if(p<.5){const k=p/.5,[x,y,r]=OUT(k**2.1);return[x,y,norm(r-AX)*cl(k/.12),1+.32*k*k]}
 const k=(p-.5)/.5,[x,y,r]=BACK(1-(1-k)**2.3),z=cl((1-k)/.12);return[x,y,norm(r-AX)*z,1+.32*(1-k)**2]};
const draw=p=>{
 if(p<=0||p>=1){art.innerHTML='';rest.style.display='';return}
 let ghosts='';const n=A(p);
 for(const [d,o] of [[.075,.10],[.05,.18],[.025,.32]]){const q=p-d;if(q<=0)continue;const a=A(q),s=Math.hypot(a[0]-n[0],a[1]-n[1]);if(s<1100&&s>40){a[4]=o*cl((s-40)/260);ghosts+=sh(a)}}
 rest.style.display='none';art.innerHTML=vortex(p)+ghosts+sh(n);
 grad.setAttribute('gradientTransform',`rotate(${turnBig.toFixed(1)} ${CX} ${CY})`);
 stop.setAttribute('stop-color',`rgb(${[22,226,122].map((c,i)=>Math.round(c+([244,247,249][i]-c)*morphBig)).join()})`);
};
let busy=false;
const still=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
/** from: 0 = cały lot, 0.5 = sam powrót (lotka wlatuje i ląduje w logo) */
function play(from=0,ms=MS){
 if(busy||still())return;
 busy=true;if(!PARTS[0].from)prepare();let t0=0;
 const step=n=>{t0=t0||n;const p=from+(n-t0)/ms;draw(p);if(p<1)requestAnimationFrame(step);else busy=false};
 requestAnimationFrame(step);
}
btn.addEventListener('click',()=>play());
/** v471: otwarcie aplikacji: logo czeka bez lotki, a gdy ekran startowy znika, lotka w nim ląduje. */
function land(delay,ms){if(busy||still())return;prepare();draw(.5);setTimeout(()=>play(.5,ms*2),delay)}
window.BadmintonLogo={play,land,draw:p=>{if(!PARTS[0].from)prepare();draw(p)}};
})();
