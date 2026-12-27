#!/usr/bin/env node
// EDF6 Map Viewer v5.2 offline companion. Node 18+. Keep the trusted
// EDF6_Map_Viewer_v5.2.html beside this file. No packages or network needed.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');
const HELP = [
  'node edf6-plan-v5.2.cjs context MISSION.RMPA [options] [--out context.json]',
  'node edf6-plan-v5.2.cjs preview MISSION.RMPA plan.json [options] [--out preview.json]',
  'node edf6-plan-v5.2.cjs apply MISSION.RMPA plan.json [options] --out NEW.RMPA',
  'options  --ac MISSION.AC  --hkt NAME.NAVMESH_H.HKT  --map NAME',
  '自动读取  node edf6-plan-v5.2.cjs context MISSION.RMPA --game-dir "游戏根目录"',
  'context / preview / apply 均支持 --game-dir。从点位同目录匹配 AC 或 BVM，按关卡脚本从 Root.cpk、Chunk01.cpk、Chunk02.cpk 读取地图。可用 --ac 或 --map 指定脚本或地图。',
  'road  preview / apply 加 --game-dir 游戏根目录或 --map-dir 解包地图目录，方案中写 vehicle 和 speed。可选 --hkt 代替地图目录。仅把选中的路线写到新文件。',
  'preview  --vehicle v601_tank_ai [--speed 0.3f] --map-dir MAP_FOLDER',
  '预演读取同名 MAC、RAB、MAD、HKT。也可用 --hkt 指定地图目录中的文件。默认倍率 1。仅供参考，需在游戏内验证。',
  'road 方案支持 curves 和 autoSpeed，结果查看 comparison.effectiveSpeed 和 variants[].scan.pace。步行单位填 infantry、infantry_heavy 或 infantry_wing。',
  '可选 terrain 对象含 collapsed 建筑编号数组、crush 车辆是否忽略可撞轻物。使用 --game-dir 或 --map-dir 加载非默认地形，在 context 查看建筑编号和残骸模型。',
  '输入是只读的。所有 --out 必须是新文件。context 与 preview 默认将 JSON 写到标准输出。',
  '方案采用 edf6-plan/1，将 context.base 复制到方案的 base。三步使用同一份输入。',
  '仅在可信的本地 v5.2 HTML 旁使用。不会执行 AC、方案文本或地图文件。'
].join('\n');

function options(argv) {
  const [command,...args] = argv;
  const pos = [], flags = Object.create(null);
  if (!['context','preview','apply'].includes(command)) throw Error(HELP);
  for (let i=0;i<args.length;i++) {
    const arg=args[i];
    if (!arg.startsWith('-')) {pos.push(arg);continue}
    if (!['--ac','--map','--hkt','--out','--vehicle','--speed','--map-dir','--game-dir'].includes(arg)) throw Error('未知参数 '+arg);
    const name=arg.slice(2);
    if (name in flags || !args[i+1] || args[i+1].startsWith('--')) throw Error('参数重复或缺少值 '+arg);
    flags[name]=args[++i];
  }
  if (pos.length!==(command==='context'?1:2) || !/\.rmpa$/i.test(pos[0])) throw Error(HELP);
  if (flags.vehicle&&command!=='preview'||!flags.vehicle&&flags.speed) throw Error('仅 preview --vehicle 支持 --speed，road 方案可直接用 --game-dir 或 --map-dir');
  if (flags['game-dir']&&(flags['map-dir']||flags.hkt)) throw Error('--game-dir 不能和 --map-dir、--hkt 同时使用。');
  if (flags.vehicle&&!flags['map-dir']&&!flags.hkt&&!flags['game-dir']) throw Error('车辆预演需要 --game-dir、--map-dir 或 --hkt。');
  if (command==='apply' && !flags.out) throw Error('apply 必须指定 --out 新文件.RMPA');
  if (flags.out) {
    const ext=command==='apply'?'.rmpa':'.json';
    if (path.extname(flags.out).toLowerCase()!==ext) throw Error('--out 需要 '+ext+' 文件');
    if (fs.existsSync(flags.out)) throw Error('拒绝覆盖现有文件 '+flags.out);
  }
  return {command,input:pos[0],plan:pos[1],...flags};
}

function read(file,maxMiB) {
  const stat=fs.statSync(file);
  if (!stat.isFile() || stat.size>maxMiB*1048576) throw Error('文件无效或超过 '+maxMiB+' MiB '+file);
  return fs.readFileSync(file);
}
function decode(buf) {
  const codec=buf[0]===255&&buf[1]===254?'utf-16le':buf[0]===254&&buf[1]===255?'utf-16be':'utf-8';
  return new TextDecoder(codec,{fatal:true}).decode(buf);
}
function binary(file,maxMiB) {
  const b=read(file,maxMiB);
  return b.byteLength===b.buffer.byteLength?b.buffer:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
}
function viewerFile() {
  const name='EDF6_Map_Viewer_v5.2.html';
  for (const root of [__dirname,path.dirname(__dirname)]) {
    const f=path.join(root,name);
    if (fs.existsSync(f)) return f;
  }
  throw Error('请将 '+name+' 和 edf6-plan-v5.2.cjs 放在同一目录。');
}

// Headless DOM for the viewer's synchronous startup and editor controls.
// No rendering, permission prompts, user scripts, URLs or network APIs.
function bootstrap() {
  const noop=()=>{}, nodes=new Map();
  const gl=new Proxy({
    getShaderParameter:()=>true,getProgramParameter:()=>true,getExtension:()=>null,
    getParameter:()=>16384,getAttribLocation:()=>0,getUniformLocation:()=>null
  },{get:(o,k)=>o[k]||(/^create/.test(k)?()=>({}):noop)});
  const drawing=new Proxy({measureText:()=>({width:0})},{get:(o,k)=>o[k]||noop});
  function element(tag,id='') {
    return {id,tagName:tag.toUpperCase(),type:'',style:{},dataset:{},options:[],files:[],children:[],
      value:'',textContent:'',checked:false,disabled:false,hidden:false,width:1600,height:1000,clientWidth:1600,clientHeight:1000,
      set innerHTML(v){this.content=v;this.options=[];this.children=[]},get innerHTML(){return this.content||''},
      get valueAsNumber(){return this.value===''?NaN:Number(this.value)},
      get selectedOptions(){return this.options.filter(o=>o.value===this.value)},
      add(o){this.options.push(o);if(this.options.length===1||o.selected)this.value=o.value},
      appendChild(o){this.children.push(o);return o},
      replaceChildren(...a){this.children=a;if(this.tagName==='SELECT')this.options=a},
      classList:{toggle:noop,remove:noop,add:noop},remove:noop,focus:noop,blur:noop,
      addEventListener:noop,setAttribute:noop,querySelectorAll:()=>[],
      getContext:t=>t==='webgl2'?gl:drawing,
      getBoundingClientRect:()=>({x:0,y:0,left:0,top:0,width:1600,height:1000,right:1600,bottom:1000})
    };
  }
  globalThis.Option=function(text,value=text){this.text=text;this.value=String(value)};
  for (const m of viewerMarkup.matchAll(/<(\w+)\b[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const e=element(m[1],m[2]);
    e.value=m[0].match(/\bvalue="([^"]*)"/)?.[1]||'';
    e.type=m[0].match(/\btype="([^"]*)"/)?.[1]||'';
    e.checked=/\bchecked\b/.test(m[0]);e.hidden=/\bhidden\b/.test(m[0]);
    nodes.set(e.id,e);
  }
  for(const m of viewerMarkup.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){
    const e=nodes.get(m[1]);
    for(const o of m[2].matchAll(/<option\b([^>]*)>([^<]*)/g)){
      e.add({text:o[2],value:o[1].match(/\bvalue="([^"]*)"/)?.[1]??o[2],selected:/\bselected\b/.test(o[1])});
    }
  }
  delete globalThis.viewerMarkup;
  globalThis.document={body:element('body'),getElementById:id=>nodes.get(id)||(nodes.set(id,element('div',id)),nodes.get(id)),
    createElement:element,createDocumentFragment:()=>element('div'),querySelectorAll:()=>[],addEventListener:noop};
  globalThis.window=globalThis;globalThis.EDF_I18N={t:x=>x,language:'zh-CN'};
  globalThis.console={log:noop,warn:noop,error:noop,info:noop};
  globalThis.devicePixelRatio=1;globalThis.navigator={};
  globalThis.requestAnimationFrame=globalThis.addEventListener=noop;
  globalThis.alert=globalThis.confirm=()=>{throw Error('该操作需要在浏览器中确认。')};
}

// Only the companion viewer is executable code. All paths, script content
// and plan JSON cross the context as data. vm is not a malicious-HTML sandbox.
function headless(filename) {
  const html=decode(read(filename,8));
  const script=Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g),m=>m[1]).find(s=>s.includes('const RMPA_NATIVE=')&&s.includes('const RMPA_FULL='));
  if (!script) throw Error('未找到受支持的地图编辑器');
  const ctx=vm.createContext({
    viewerMarkup:html.slice(0,html.indexOf('<script')),TextEncoder,TextDecoder,structuredClone,
    performance:{now:()=>performance.now()},crypto:{subtle:{digest:(...a)=>webcrypto.subtle.digest(...a)}},
    setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout
  },{codeGeneration:{strings:false,wasm:false}});
  const run=source=>vm.runInContext(source,ctx,{filename:path.basename(filename)});
  run('('+bootstrap.toString()+')()');run(script);
  return {ctx,run};
}

async function load(rt,opt) {
  const {ctx,run}=rt;
  ctx.inputBytes=binary(opt.input,64);
  ctx.inputName=path.basename(opt.input);
  await run(`(async()=>{
    const parsed=RMPA_NATIVE.parse(inputBytes);
    await loadMissionJSON({name:inputName.replace(/\\.rmpa$/i,'.json'),text:async()=>JSON.stringify(parsed.data)});
    missionRawBuffer=inputBytes;rmpaNativeBaseline=parsed;rmpaNativeInputName=inputName;
    $('missionJsonName').textContent=inputName;updateMissionStatus();
  })()`);
  ctx.mapLabel=opt.map||'';
  if(opt.hkt) {
    ctx.hktName=path.basename(opt.hkt);ctx.hktBytes=binary(opt.hkt,512);
    run(`scene.name=mapLabel||mapKey(hktName);
      if(mapKey(scene.name)!==mapKey(hktName))throw Error('HKT 与 --map 名称不一致');
      navMesh=parseHKT(hktBytes,hktName);scene.bounds=navMesh.bounds;
      delete globalThis.hktBytes;`);
  } else run('scene.name=mapLabel');
  if(opt.ac){
    ctx.acSource=opt.scriptText??decode(read(opt.ac,8));ctx.acFileName=path.basename(opt.ac);
    run(`driveScript=readAllAC(acSource);
      setSpawnRanges(readSpawnRanges(acSource),acFileName);
      delete globalThis.acSource;`);
  }
}

// Match all decoded, writable fields including group order, connections,
// names and facing. Only actual float32 fields are rounded.
function verifyRmpa() {
  if(missionIsRmpaProcessor()&&missionRouteTopologyDirty)rebuildRouteTopology();
  const check=validateMissionStructure();
  if(!check.ok)throw Error('关卡验证失败 '+check.errors.join(' / '));
  const built=RMPA_FULL.encode(missionRawBuffer,mission.sourceRaw,rmpaNativeBaseline,allRouteItems());
  const actual=RMPA_NATIVE.parse(built.buffer).data,expected=mission.sourceRaw;
  function eq(a,b,label){
    if(a!==b)throw Error('RMPA 回读不一致 '+label);
  }
  function float(a,b,label){
    if(!Number.isFinite(a)||!Number.isFinite(b))throw Error('RMPA 非法数值 '+label);
    eq(Math.fround(a),b,label);
  }
  for(const kind of ['routes','spawnpoints','shapes']){
    const src=expected[kind]?.groups||[],dst=actual[kind]?.groups||[];
    eq(src.length,dst.length,kind);
    for(let i=0;i<src.length;i++){
      const a=src[i],b=dst[i],tag=kind+'/'+i;
      eq(a.name,b.name,tag);eq(a[kind].length,b[kind].length,tag);
      for(let j=0;j<a[kind].length;j++){
        const x=a[kind][j],y=b[kind][j],label=tag+'/'+j;
        eq(x.name,y.name,label);
        if(kind==='routes'){
          for(const key of ['index','unk2','connection_type','info_type'])eq(x[key],y[key],label+'/'+key);
          eq(JSON.stringify(x.connctions||x.connections||[]),JSON.stringify(y.connctions),label+'/links');
        }else eq(x.id,y.id,label+'/id');
        if(kind==='shapes'){
          for(const key of ['type','unk1','unk2'])eq(x[key],y[key],label+'/'+key);
          for(const key of ['height','radius'])float(x.data[key],y.data[key],label+'/'+key);
        }
        for(const key of kind==='routes'?['position']:kind==='shapes'?['position','unk_vec','rec_size']:['position','facing']){
          const u=(x.data||x)[key],v=(y.data||y)[key];eq(u.length,3,label+'/'+key);
          for(let k=0;k<3;k++)float(u[k],v[k],label+'/'+key+'/'+k);
        }
      }
    }
  }
  return {buffer:built.buffer,structural:built.structural,warnings:check.warnings};
}

function configureVehicle({ctx,run},opt) {
  ctx.vehicleKey=(opt.vehicle||"v610_ptruck_gun_ai").toLowerCase();
  ctx.speedText=opt.speed??'1';
  run(`if(!Object.hasOwn(moveUnits,vehicleKey))throw Error('未知车辆 '+vehicleKey+'，可选 '+Object.values(moveUnits).map(u=>u.id).join(', '));
    globalThis.vehicleOptions=unitSettings(vehicleKey,driveRatio(speedText),3);`);
}
// Resolve exactly one map with the same discovery rules as the browser.
function driveBundle({ctx,run},opt) {
  configureVehicle({ctx,run},opt);
  const folder=path.resolve(opt['map-dir']||path.dirname(opt.hkt));
  if(opt.hkt&&fs.realpathSync(path.dirname(opt.hkt))!==fs.realpathSync(folder))throw Error('--hkt 必须位于 --map-dir 目录中');
  ctx.mapFiles=fs.readdirSync(folder,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>({name:f.name}));
  ctx.requestMap=opt.map||(opt.hkt?path.basename(opt.hkt):'');
  const bundles=run('discoverMapBundles(mapFiles).filter(b=>!requestMap||b.label===mapKey(requestMap))');
  if(!bundles.length)throw Error('未找到同名 MAC 与 RAB，请检查地图目录和名称 '+folder);
  if(bundles.length>1)throw Error('目录中有多张地图，请用 --map 指定 '+bundles.map(b=>b.label).join(', '));
  const b=bundles[0];
  if(!b.madFile.length||!b.hktFile.length)throw Error(b.label+' 缺少匹配的 '+(!b.madFile.length?'MAD ':'')+(!b.hktFile.length?'HKT':''));
  opt.hkt??=path.join(folder,b.hktFile[0].name);
  return {folder,mac:b.macFile[0].name,rabs:b.rabFiles.map(f=>f.name),mad:b.madFile[0].name};
}

function gameScript({run},opt) {
  const dir=path.dirname(opt.input);
  let script=opt.ac;
  if(!script){
    const names=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&/\.(ac|bvm)$/i.test(e.name)).map(e=>e.name);
    const stem=path.parse(opt.input).name.toUpperCase();
    const match=ext=>names.filter(name=>name.toUpperCase()===stem+ext);
    const ac=match('.AC'),peers=ac.length?ac:match('.BVM');
    if(peers.length>1||(!peers.length&&names.length>1&&!opt.map))throw Error('存在多个关卡脚本，无法确定匹配项。请使用 --ac。');
    const name=peers[0]||(names.length===1?names[0]:null);
    if(name)script=path.join(dir,name);
  }
  let info=null;
  if(script){
    const data=read(script,8),bvm=/\.bvm$/i.test(script);
    info=run('edfMissionMap').identify(data,bvm?'MISSION.BVM':'MISSION.AC');
    if(!bvm){opt.ac=script;opt.scriptText=decode(data)}
    else delete opt.ac;
  }
  if(!opt.map){
    if(!script)throw Error('未找到点位同目录的 AC 或 BVM，请使用 --ac 或 --map。');
    if(!info.name||info.alternatives.length)throw Error('关卡地图缺失或不唯一，请使用 --map 指定地图。');
    opt.map=info.name;
  }
  const key=opt.map.replace(/\.mac$/i,'').toUpperCase();
  if(!/^[A-Z0-9_][A-Z0-9_-]{0,127}$/.test(key))throw Error('地图名无效。');
  opt.map=key;
  return {script:script?path.basename(script):null,map:key,mapCall:info?.name||null};
}

// Adapt read-only handles to the same bounded File.slice API used by the GUI.
// Neither the mission text nor the archive catalog supplies filesystem paths.
async function gameBundle({ctx,run},opt,source) {
  const library=run('edfLibrary'),folder=path.resolve(opt['game-dir']);
  const files=[],handles=[];
  try{
    for(const f of fs.readdirSync(folder,{withFileTypes:true})){
      if(!f.isFile()||!/^(?:root|chunk01|chunk02)\.cpk$/i.test(f.name))continue;
      const handle=await fs.promises.open(path.join(folder,f.name),'r');
      handles.push(handle);
      const {size}=await handle.stat();
      files.push({name:f.name,size,slice(start,end){
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>size||end<=start||end-start>16*1048576)throw Error('无效的 CPK 读取范围。');
        return {async arrayBuffer(){
          const bytes=new Uint8Array(end-start);
          for(let i=0;i<bytes.length;){
            const {bytesRead}=await handle.read(bytes,i,bytes.length-i,start+i);
            if(!bytesRead)throw Error('CPK 文件被截断 '+f.name);
            i+=bytesRead;
          }
          return bytes.buffer;
        }};
      }});
    }
    const lib=await library.scan(files,null);
    if(!lib.maps.includes(opt.map))throw Error([opt.map+' 未在 CPK 中找到。',...lib.notes].join(' '));
    const res=library.resources(lib,opt.map,{});
    if(!res.hkt||!res.mad)throw Error(opt.map+' 缺少 HKT 或 MAD。');
    ctx.hktName=res.hkt.name;ctx.hktBytes=await res.hkt.arrayBuffer();
    run('navMesh=parseHKT(hktBytes,hktName);delete globalThis.hktBytes;');
    ctx.mapNames={mac:res.mac.name,rabs:res.rabs.map(f=>f.name),mad:res.mad.name};
    ctx.mapMAC=await res.mac.arrayBuffer();ctx.mapRAB=[];
    for(const f of res.rabs)ctx.mapRAB.push(await f.arrayBuffer());
    ctx.mapMAD=await res.mad.arrayBuffer();
    const mp=await run('('+loadMap.toString()+')(true)');
    const fields=res.resolveFields(mp);
    if(!fields.length&&!run('scene.meshes.length'))throw Error(opt.map+' 没有可用模型或地形。');
    for(const f of fields){
      ctx.fieldBytes=await f.arrayBuffer();ctx.fieldName=f.name;
      await run(`(async()=>{
        const count=scene.pickSurfaces.length;
        await addFMB(fieldBytes,fieldName);
        if(scene.pickSurfaces.length===count)throw Error('FMB 没有有效地形分块 '+fieldName);
      })()`);
      delete ctx.fieldBytes;
    }
    Object.assign(source,{archive:res.mac.archive,fields:fields.map(f=>f.name),warnings:lib.notes});
  }finally{
    await Promise.all(handles.map(h=>h.close()));
  }
}

// This function runs in the isolated viewer. Use its speed cap, swept body,
// ground and collision probes, trip direction and risk grouping unchanged.
async function loadMap(loadFields=false){
  const nav=navMesh;
  loadMaterialTexture=()=>null;
  const {mp}=await buildRaw(mapMAC,mapRAB,mapNames,true);
  // No GPU textures are needed for the headless collision checks.
  textureRegistry.clear();
  delete globalThis.mapMAC;delete globalThis.mapRAB;
  navMesh=nav;
  mad=parseMAD(mapMAD,mapNames.mad);
  delete globalThis.mapMAD;
  if((!scene.meshes.length&&!loadFields)||!nav?.ind?.length||!mad?.triTotal)throw Error('未加载有效的 MAC/RAB 模型、HKT 导航或 MAD 碰撞几何');
  return mp;
}
async function inspectRoutes(){
  const cfg=vehicleOptions,nav=terrainNav(navMesh);
  const geometry={map:scene.name,models:true,mad:true,hkt:true,meshes:scene.meshes.length,
    missingModels:scene.report.filter(s=>/^(ERR|MISS) /.test(s)).length,madTriangles:mad.triTotal,navTriangles:nav.ind.length/3};
  const routes=[],cancelled=()=>false,progress=()=>{};
  const scan={crush:crushFor(cfg),radius:Math.hypot(Math.max(cfg.profile.maxZ,-cfg.profile.minZ),cfg.width/2)+1,
    height:cfg.height,step:cfg.step,cancelled,progress};
  for(const route of proposedRoutes){
    planTrial=route;
    const plan=tripPlan({draft:true});
    planTrial=null;
    if(plan.error)throw Error(route.name+' '+plan.error);
    const path=drivePath(plan,cfg),points=path.samples.map(q=>q.p);
    const count=points.length;
    if(cfg.truck&&path.samples.some(q=>q.turn)){
      points.breaks=new Set([count]);
      for(const q of drivePath(plan,{...cfg,wideArc:true}).samples)points.push(q.p);
    }
    const model=await roadSurface(scene,points,scan);
    const collision=await buildDriveMAD(mad,points,scan);
    if(!await driveInspect(path,cfg,{model,collision,nav},cancelled,progress))throw Error('预演未完成 '+route.name);
    cfg.checkWidth=route.width;
    const pace=await paceRun(path,cfg,model,collision,nav,cancelled,route.avoid||[]);
    const counts={},warnings=[];
    if(geometry.missingModels)warnings.push('部分地图模型未加载');
    if(!model?.stats.triangles)warnings.push('沿线未命中模型');
    if(!collision?.stats.triangles)warnings.push('沿线未命中 MAD 碰撞面');
    if(model?.stats.truncated||collision?.stats.truncated)warnings.push('局部索引不完整');
    if(path.supported<count)warnings.push('部分采样点没有地面支撑');
    function risk(r){
      const q=driveFrame(path,r.s),world=[q.p[0],q.y,q.p[2]];
      const source=r.source||({'转弯空间不足':'车体转弯半径','弯速偏高':'转弯速度估算','腾空风险':'前轴高度与车速估算'}[r.type]||'地面支撑采样');
      const unit=['侧倾','横坡','陡坡'].includes(r.type)?'deg':r.type==='弯速偏高'?'km/h':
        ['边缘缺口','导航缺口'].includes(r.type)?'samples':['转身扫碰','车身受阻','步行受阻'].includes(r.type)?null:'m';
      return {type:r.type,level:r.level,source,edge:r.edge.label,distance:r.s,world,contact:r.contact||undefined,
        object:r.name||undefined,value:unit?r.value:undefined,unit:unit||undefined};
    }
    for(const r of path.signals)counts[r.type]=(counts[r.type]||0)+1;
    routes.push({name:route.name,distance:path.total,durationSeconds:Number.isFinite(path.duration)?path.duration:null,
      terrain:terrainInfo(),padSamples:terrainNavCount(path),near:path.near,crush:crushFor(cfg),pace,samples:count,supported:path.supported,model:model.stats,collision:collision.stats,warnings,
      high:path.high,medium:path.spans.length-path.high,counts,
      spans:path.spans.map(r=>({...risk(r),start:r.start,end:r.end,reasons:r.reasons.map(risk)}))});
  }
  return {vehicle:cfg.profile.id,speedRatio:cfg.ratio,maxMps:cfg.profile.top,targetMps:cfg.v,
    width:cfg.width,length:cfg.length,step:cfg.step,radius:cfg.radius,geometry,routes,
    note:'仅供路线筛查，需实机确认。距离单位为米，world 是车体路径 XYZ，contact 是估计接触点 XYZ。high 和 medium 统计区段，counts 统计各类提示。'};
}

async function main(argv) {
  if(!argv.length||argv.includes('--help')||argv.includes('-h')){process.stdout.write(HELP+'\n');return}
  const opt=options(argv);
  let text=null,road=null,terrain=null;
  if(opt.command!=='context'){
    text=decode(read(opt.plan,8));
    const raw=JSON.parse(text);terrain=raw?.terrain;
    road=Array.isArray(raw?.operations)&&raw.operations.find(o=>o?.op==='route'&&o.mode==='road');
    if(road&&!opt.hkt&&!opt['map-dir']&&!opt['game-dir'])throw Error('道路择优需要 --game-dir、--map-dir 或 --hkt');
  }
  const withMap=opt['map-dir']&&(terrain||opt.command==='context');
  if(opt['map-dir']&&!opt.vehicle&&!road&&!withMap)throw Error('此方案不需要 --map-dir');

  const rt=headless(viewerFile()),{ctx,run}=rt;
  const source=opt['game-dir']?gameScript(rt,opt):null;
  const cfg=road&&!opt.vehicle?{...opt,vehicle:String(road.vehicle||''),speed:road.speed}:opt;
  if(source)configureVehicle(rt,cfg);
  const bundle=!source&&(opt.vehicle||road||withMap)?driveBundle(rt,cfg):null;
  if(cfg.hkt)opt.hkt=cfg.hkt;
  if(!run('typeof window.EDF6Editor?.context==="function"'))throw Error('此 HTML 缺少 EDF6Editor 接口');
  await load(rt,opt);
  // The GUI already displays these details. Include the first six diagnostics
  // in CLI failures so an existing topology problem can be located by node.
  const request=async expression=>{
    try{return await run(expression)}
    catch(e){
      const issues=run('validateMissionStructure().errors.slice(0,6)');
      if(!issues.length)throw e;
      throw Object.assign(Error(e.message),{issues});
    }
  };
  let result;
  ctx.planSource=text;
  if(source)await gameBundle(rt,opt,source);
  else if(bundle){
    const {folder,...names}=bundle;
    ctx.mapNames=names;
    ctx.mapMAC=binary(path.join(folder,names.mac),256);
    ctx.mapRAB=names.rabs.map(name=>binary(path.join(folder,name),2048));
    ctx.mapMAD=binary(path.join(folder,names.mad),512);
    await run('('+loadMap.toString()+')()');
  }
  if((source||bundle)&&terrain)run('terrainApply(JSON.parse(planSource).terrain)');
  if(opt.command==='context')result=await request('window.EDF6Editor.context()');
  else {
    result=await request('window.EDF6Editor.preview(JSON.parse(planSource))');
    if(!result?.id)throw Error('方案预览没有返回有效 ID');
    if(opt.vehicle){
      if(!result.routes?.length)throw Error('车辆预演需要至少一条新增路线');
      ctx.proposedRoutes=result.routes;
      result.drive=await run('('+inspectRoutes.toString()+')()');
    }
    if(opt.command==='apply'){
      ctx.proposalId=result.id;
      run('window.EDF6Editor.apply(proposalId)');
      const encoded=run('('+verifyRmpa.toString()+')()');
      const out=Buffer.from(new Uint8Array(encoded.buffer));
      fs.writeFileSync(opt.out,out,{flag:'wx'});
      result={output:path.resolve(opt.out),bytes:out.length,verified:true,structural:encoded.structural,
        warnings:encoded.warnings,changes:result.changes,routes:result.routes};
    }
  }
  if(source)result={...result,gameSource:source};
  const json=JSON.stringify(result,null,2)+'\n';
  if(opt.out&&opt.command!=='apply'){
    fs.writeFileSync(opt.out,json,{encoding:'utf8',flag:'wx'});
    process.stdout.write(JSON.stringify({output:path.resolve(opt.out),bytes:Buffer.byteLength(json)})+'\n');
  }else process.stdout.write(json);
}

if(require.main===module)main(process.argv.slice(2)).catch(e=>{
  process.stderr.write(JSON.stringify({error:String(e.message||e),issues:e.issues})+'\n');process.exitCode=1;
});
module.exports={headless,load,verifyRmpa};
