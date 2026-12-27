// Preview pictures for shared links, one for each person, and the sky at the top of their pages.
// Usage: node og.js <folder that holds everyone.html> [part] [parts]. Needs Playwright. Run parts side by side to go faster.
const {chromium}=require('playwright'),fs=require('fs'),path=require('path');
const [,,site='.',part=0,parts=1]=process.argv,out=path.resolve(site,'everyone/og');
// Their quotes are by someone else, which a picture with no room for a credit would hide. These show the first lines of the text.
const ABOUT=['walker','manbac','bomma','runaways','yemen-twins','kacana','masaga','ashu','saitam','tabwel','rami','bukah'];
(async()=>{
 const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 const p=await b.newPage({viewport:{width:1200,height:630}});await p.goto('file://'+path.resolve(site,'everyone.html'));
 await p.addStyleTag({content:'main,#top,#zoom{display:none!important}#o{position:fixed;inset:0;background:linear-gradient(90deg,rgba(21,10,25,.93) 38%,rgba(21,10,25,.35) 62%,transparent 74%);padding:56px 0 48px 64px;display:flex;flex-direction:column}#o h1{font:600 80px/1.02 Alegreya;margin:auto 0 14px;width:660px;text-wrap:balance}#o p{font:600 30px/1.25 Alegreya;color:#ffd48a;margin:0 0 22px;width:640px;text-wrap:balance}#o div{font:italic 500 33px/1.32 Alegreya;width:620px;margin-bottom:auto;text-wrap:pretty}#o b{font:500 26px "Alegreya Sans";color:#cdb9c9}'});
 await p.evaluate(()=>{everyone.hold=true;everyone.explore();for(const q of everyone.PEOPLE){q.full=q.name;q.name=''}const o=document.createElement('div');o.id='o';o.innerHTML='<h1></h1><p></p><div></div><b>protik.info/everyone</b>';document.body.append(o)});
 const ids=(await p.evaluate(()=>everyone.PEOPLE.map(q=>q.id))).filter((_,i)=>i%parts==part);fs.mkdirSync(out,{recursive:true});
 for(const id of ids){
  await p.evaluate(([id,ABOUT])=>{const E=everyone,q=E.PEOPLE.find(p=>p.id===id);E.open(q,true);E.cam.rot=0;E.cam.p=50;E.cam.x=q.pos[0]-320/50;E.cam.y=q.pos[1]-10/50;
   const [h,d,t]=document.getElementById('o').children;h.textContent=q.full;h.style.fontSize=q.full.length>24?'60px':q.full.length>15?'70px':'';d.textContent=q.at+'. '+q.when+'.';
   const say=q.quote&&q.quote.length<=150&&!ABOUT.includes(q.id)?'“'+q.quote.replace(/“/g,'‘').replace(/”/g,'’')+'”':null,s=q.text.split(/(?<=[.?!]) /);let x=s[0];for(const y of s.slice(1))if((x+' '+y).length<=185)x+=' '+y;else break;t.textContent=say||x;t.style.fontStyle=say?'':'normal'},[id,ABOUT]);
  for(let i=0;i<40;i++){await p.waitForTimeout(60);if(i>2&&!(await p.evaluate(()=>everyone.state().waiting)))break}
  await p.waitForTimeout(420);await p.screenshot({path:out+'/'+id+'.jpg',type:'jpeg',quality:76});
 }
 if(part==0){await p.evaluate(()=>{document.getElementById('o').remove();everyone.explore();const q=everyone.PEOPLE.find(p=>p.id==='onfim');everyone.cam.p=50;everyone.cam.x=q.pos[0]+60;everyone.cam.y=q.pos[1]+40});await p.waitForTimeout(1500);await p.addStyleTag({content:'#marks{display:none}'});await p.screenshot({path:path.resolve(out,'../field.jpg'),type:'jpeg',quality:78})}
 await b.close();
})();
