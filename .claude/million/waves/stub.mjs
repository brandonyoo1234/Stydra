import fs from 'fs'
const src = fs.readFileSync(process.argv[2],'utf8').replace('export const meta','const meta')
let n=0; const labels=[]
const agent = async (p,o={})=>{ if(typeof p!=='string'||p.includes('undefined')||p.includes('[object Object]')) throw new Error('bad prompt '+o.label+' '+String(p).slice(0,200)); n++; labels.push(o.label+':'+o.model)
  const l=o.label||''
  if(l.startsWith('audit')) return {candidates:[{title:'t',funnel_stage:'s',evidence:'e',impact:'i',fix:'f',files:['a'],size:'S',verify:'v',confidence:.5}]}
  if(l==='plan') return {items:[1,2,3].map(i=>({key:'k'+i,title:'T'+i,brief:'/b'+i,owned_files:['f'+i],why:'w'})),dropped:'d'}
  if(l.startsWith('impl')) return {ok:true,branch:'b',worktree_path:'/w',commits:['c'],gate:'g',reproduced_before:'r',mutants:'m',measured_after:'a',findings:'f'}
  if(l.startsWith('review')) return {verdict:'fix',blocking:[{file:'f',issue:'i',evidence:'e'}],nonblocking:[]}
  return 'text' }
const parallel = async ts=>Promise.all(ts.map(t=>t().catch(()=>null)))
const pipeline = async (items,...st)=>Promise.all(items.map(async(it,i)=>{let r=it; for(const s of st){ r=await s(r,it,i)} return r}))
const f = new Function('agent','parallel','pipeline','phase','log','args','budget', 'return (async()=>{'+src+'})()')
const out = await f(agent,parallel,pipeline,()=>{},()=>{},undefined,{total:null})
console.log(n, [...new Set(labels.map(l=>l.split(':').pop()))], labels.filter(l=>l.startsWith('audit')).length, JSON.stringify(out).slice(0,200))
