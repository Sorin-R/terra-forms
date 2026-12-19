import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {chromium} from '@playwright/test'
import {join} from 'node:path'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const site='https://forms.terraconnect.co.uk/'
const pdf='Terra-Forms-Installation-Guide.pdf'
const pages=[]
let section,p
for (const row of [1,2,3].map(i=>fs.readFileSync('part'+i+'.txt','utf8')).join('\n').split(/\r?\n/)){
 if(!row.trim())continue
 const text=row.slice(1)
 if(row.startsWith('#'))section=text
 else if(row.startsWith('@')){
 const [id,title]=text.split('|')
 pages.push(p={id,title,section,rows:[]})
 }else p.rows.push(row)
}
const fmt=n=>String(n).padStart(2,'0')
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const inline=s=>esc(s).replace(/~([^~]+)~/g,'<code>$1</code>').replace(/\*([^*]+)\*/g,'<strong>$1</strong>').replace(/\[([^\]]+)\]\(([^)]+)\)/g,(_,txt,url)=>{
 if(url.startsWith('#')){
 const n=pages.findIndex(q=>q.id===url.slice(1))
 if(n===-1)throw Error(url)
 return '<a href="'+url+'">'+txt+'<span class="print"> (p. '+(n+1)+')</span></a>'
 }
 return '<a href="'+url+'" target="_blank" rel="noopener">'+txt+' ↗</a>'
})
const icon='<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/></svg>'
const label='<span class="mark">'+icon+'</span>Terra Forms'
const shot=name=>{
 const format=fs.existsSync('shots/'+name+'.webp')?'webp':'png'
 return 'data:image/'+format+';base64,'+fs.readFileSync('shots/'+name+'.'+format).toString('base64')
}
function body(q){
 const rows=q.rows
 let out='<p class="lead">'+inline(rows[0])+'</p>'
 for(let j=1;j<rows.length;j++){
 const r=rows[j], t=r.slice(1)
 if(r.startsWith('%')){
 const [name,caption,cl='wide']=t.split('|')
 out+='<figure class="'+cl+'"><button class="zoom" aria-label="Enlarge '+esc(caption)+'"><img alt="'+esc(caption)+'" src="'+shot(name)+'"><span>⤢</span></button><figcaption>'+esc(caption)+'</figcaption></figure>'
 }else if(r.startsWith('|')){
 out+='<table><thead><tr>'+t.split('|').map(v=>'<th>'+inline(v)+'</th>').join('')+'</tr></thead><tbody>'
 while(rows[j+1]?.startsWith('|'))out+='<tr>'+rows[++j].slice(1).split('|').map(v=>'<td>'+inline(v)+'</td>').join('')+'</tr>'
 out+='</tbody></table>'
 }else if(r.startsWith('~')){
 let code=t
 while(rows[j+1]?.startsWith('~'))code+='\n'+rows[++j].slice(1)
 out+='<pre>'+esc(code)+'</pre>'
 }else if(r.startsWith('+'))out+='<h2>'+inline(t)+'</h2>'
 else if(r[0]==='!'||r[0]==='>')out+='<aside class="'+(r[0]==='!'?'warn':'tip')+'"><b>'+(r[0]==='!'?'!':'i')+'</b><div>'+inline(t)+'</div></aside>'
 else if(/^\d /.test(r))out+='<div class="step"><b>'+r[0]+'</b><div>'+inline(t.trim())+'</div></div>'
 else if(r[0]==='-')out+='<label class="check"><input type="checkbox"><span>'+inline(t.trim())+'</span></label>'
 else out+='<p>'+inline(r)+'</p>'
 }
 return out
}
const nav=pages.map((q,i)=>(pages[i-1]?.section===q.section?'':'<h3>'+esc(q.section)+'</h3>')+'<a href="#'+q.id+'"><small>'+fmt(i+1)+'</small><span>'+esc(i?q.title:'Start here')+'</span></a>').join('')
const article=pages.map((q,i)=>'<article id="'+q.id+'" data-page="'+q.id+'"><div class="paperhead print"><div class="brand">'+label+'</div><span>INSTALLATION GUIDE &nbsp; / &nbsp; 3.6</span></div><div class="kicker">'+esc(q.section)+' <i></i> '+fmt(i+1)+' / '+pages.length+'</div><h1>'+esc(q.title)+'</h1><div class="content">'+body(q)+'</div><div class="paperfoot print"><a href="https://forms.terraconnect.co.uk/docs/">forms.terraconnect.co.uk/docs/</a><span>'+fmt(i+1)+' &nbsp; / &nbsp; '+pages.length+'</span></div><div class="nextprev">'+(i?'<a href="#'+pages[i-1].id+'">← Previous</a>':'<span></span>')+(i+1<pages.length?'<a href="#'+pages[i+1].id+'">'+esc(pages[i+1].title)+' →</a>':'<a href="#start">Back to start ↑</a>')+'</div></article>').join('')
const template=fs.readFileSync('reader.html','utf8')
const html=template.replace('BRAND_MARK',label).replace('LINKS_HERE',nav).replace('SECTIONS_HERE',()=>article)
const printDir='../../output/pdf',webDir='../../output/web'
fs.mkdirSync(printDir,{recursive:true});fs.mkdirSync(webDir,{recursive:true})
fs.writeFileSync(webDir+'/index.html',html)
fs.writeFileSync(printDir+'/Terra-Forms-Installation-Guide.html',html.replace('href="'+pdf+'"','href="'+site+'docs/'+pdf+'"'))
const browser=await chromium.launch({channel:'chrome'})
try{
const page=await browser.newPage()
page.on('pageerror',e=>console.error(e.message))
await page.goto(new URL('../../output/web/index.html',import.meta.url).href)
await page.emulateMedia({media:'print'})
await page.evaluate(async()=>{await Promise.all([...document.querySelectorAll('figure img')].map(i=>i.decode()))})
const issues=await page.evaluate(()=>Array.from(document.querySelectorAll('article')).map(a=>[a.dataset.page,Math.floor(a.querySelector('.paperfoot').getBoundingClientRect().top-a.querySelector('.content').getBoundingClientRect().bottom),a.scrollWidth-a.clientWidth]))
console.log('Bottom margin',issues.map(([n,d,w])=>n+' '+d+(w?' width! '+w:'')).join(' / '))
await page.pdf({path:printDir+'/'+pdf,format:'A4',printBackground:true,preferCSSPageSize:true,outline:true,tagged:true})
console.log('pages',pages.length,'pdf size',fs.statSync(printDir+'/'+pdf).size,'html size',html.length)
await page.emulateMedia({media:'screen'})
for(const width of [1440,375]){
 await page.setViewportSize({width,height:950})
 for(const q of pages){
 await page.evaluate(id=>{location.hash=id},q.id)
 await page.waitForSelector('article[data-page="'+q.id+'"]:visible',{timeout:2100})
 if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))console.log('Overflow',q.id,width)
 if(['start','download'].includes(q.id))await page.screenshot({path:'../../tmp/pdfs/site'+width+q.id+'.png'})
 }
}
}finally{await browser.close()}
