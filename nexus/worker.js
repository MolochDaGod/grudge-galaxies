// Cloudflare Worker "grudge-nexus": serves the Nexus codex page and its data from the R2 bucket "grudge-nexus".
// Routes: info.grudge-studio.com/nexus* and info.grudge-studio.com/api/v1/nexus*. Binding: BUCKET.
// Attributes & pools, as written on the codex page (info.grudge-studio.com/nexus#attributes); nexus-data.json can
// override them with ATTRS / POOLS
const ATTRS=[
['strength','Strength','Melee damage; heavy weapons. Main stat for Vanguard and Reaver.',['vanguard','reaver']],
['vitality','Vitality','Health and toughness. Metal (plate) gear leans Vitality.',[]],
['endurance','Endurance','Staying power and stamina.',[]],
['dexterity','Dexterity','Ranged damage and critical hits. Gunwarden, Shadowblade, Machinist.',['gunwarden','shadowblade','machinist']],
['agility','Agility','Dodge and critical damage; harder to hit.',[]],
['intellect','Intellect',"Spell power. Leywright's main stat.",['leywright']],
['wisdom','Wisdom','Healing and nature magic; Heal Damage scales with Wisdom. Lifebinder and Wildheart.',['lifebinder','wildheart']],
['tactics','Tactics','Combat discipline and group play.',[]]].map(([k,name,drives,classes])=>({k,name,drives,classes}));
const POOLS={pools:[
{k:'health',name:'Health',color:'red'},
{k:'action',name:'Action',color:'gold',spentBy:'heavy blows and physical abilities'},
{k:'mind',name:'Mind',color:'blue',spentBy:'spells and mental effort'}],
buffedBy:['doctors','entertainers','food'],wornBy:['wounds','battle fatigue']};

const NAMES={factions:d=>d.FACTIONS,classes:d=>d.CLASSES2,professions:d=>d.PD,
'profession-summaries':d=>d.P.map(([k,name,cat,start,requires,branches,summary,orRequires])=>({k,name,cat,start,requires,branches,summary,...(orRequires&&{orRequires})})),
abilities:d=>Object.entries(d.ABILITIES||{}).map(([name,[source,pool,cost,cast,cooldown,damage,text]])=>({name,source,pool,cost,cast,cooldown,damage,text})),
recipes:d=>(d.RECIPES||[]).map(([name,taughtBy,ingredients,stats,complexity,effect])=>({name,taughtBy,ingredients,stats,complexity,effect})),
'skill-rules':d=>d.SKILLRULES||[],
'gear-sets':d=>d.SETS.map(([name,material,passive,effect,proc,setBonus,attribute])=>({name,material,passive,effect,proc,setBonus,attribute})),
resources:d=>d.RES.map(([name,description])=>({name,description})),creatures:d=>d.CREATURES,
animations:d=>d.ANIMS.map(([name,use,who,length])=>({name,use,who,length})),
worlds:d=>d.LORE.WORLDS.map(name=>({name,towns:d.LORE.TOWNS[name]||[],sites:d.LORE.SITES.filter(s=>s.w===name).map(s=>s.n),renamed:d.LORE.RENAMED[name]||[]})),
sites:d=>d.LORE.SITES,lore:d=>({machines:d.LORE.MACH}),builds:d=>d.BUILDS.map(([name,role,picks])=>({name,role,picks})),
progression:d=>({classPoints:d.CR,levels:d.LVLS,pointsOf:d.PTS_OF,categoryColors:d.CATCOL}),
attributes:d=>d.ATTRS||ATTRS,pools:d=>d.POOLS||POOLS,
balance:d=>({findings:d.FIND.map(([color,title,detail])=>({color,title,detail})),mismatches:d.MISMATCH})};
const H={'access-control-allow-origin':'*','cache-control':'public, max-age=300','x-content-type-options':'nosniff'};
const json=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...H,'content-type':'application/json; charset=utf-8'}});
const slug=v=>String(v).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export default{async fetch(req,env){
 const u=new URL(req.url),p=u.pathname.replace(/\/+$/,'');
 const api=p.match(/^\/api\/v1\/nexus(?:\/([a-z-]+?)(?:\.json)?(?:\/([^\/]+))?)?(?:\.json)?$/);
 const page=p==='/nexus';
 if(!api&&!page)return fetch(req);
 if(req.method==='OPTIONS')return new Response(null,{headers:{...H,'access-control-allow-methods':'GET,HEAD,OPTIONS'}});
 if(req.method!=='GET'&&req.method!=='HEAD')return json({error:'method not allowed'},405);
 const obj=await env.BUCKET.get(page?'nexus-codex.html':'nexus-data.json');
 if(!obj)return json({error:'nexus data not uploaded yet'},503);
 if(page)return new Response(obj.body,{headers:{...H,'content-type':'text/html; charset=utf-8'}});
 const d=await obj.json(),[,name,id]=api,base=u.origin+'/api/v1/nexus';
 if(!name||name==='index')return json({era:'nexus',title:'Grudge Galaxies Nexus era',codex:u.origin+'/nexus',endpoints:Object.fromEntries(Object.keys(NAMES).map(n=>[n,base+'/'+n+'.json']))});
 if(!Object.hasOwn(NAMES,name))return json({error:'unknown resource',index:base},404);
 const data=NAMES[name](d);
 if(!id)return json({era:'nexus',resource:name,count:Array.isArray(data)?data.length:undefined,data});
 let q;try{q=slug(decodeURIComponent(id).replace(/\.json$/,''))}catch{return json({error:'bad id'},400)}
 const hit=Array.isArray(data)&&data.find(x=>[x.id,x.k,x.name,x.n,typeof x==='string'?x:null].some(v=>v&&slug(v)===q));
 return hit?json({era:'nexus',resource:name,data:hit}):json({error:'not found'},404);
}};
