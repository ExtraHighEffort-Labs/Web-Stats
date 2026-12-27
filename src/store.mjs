import {DatabaseSync,backup} from 'node:sqlite'
import {mkdirSync,existsSync,openSync,closeSync,linkSync,rmSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {requireThat,Problem,token,settings,hostname,calendar,DAY,integer} from './core.mjs'

const schema=[
 `CREATE TABLE meta(k TEXT PRIMARY KEY,v TEXT NOT NULL);
 CREATE TABLE sites(id INTEGER PRIMARY KEY AUTOINCREMENT,host TEXT NOT NULL UNIQUE,config TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE users(id INTEGER PRIMARY KEY,login TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,password TEXT NOT NULL,site INTEGER REFERENCES sites ON DELETE CASCADE);
 CREATE TABLE sessions(digest TEXT PRIMARY KEY,user INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,expires INTEGER NOT NULL);
 CREATE TABLE tokens(id INTEGER PRIMARY KEY AUTOINCREMENT,digest TEXT NOT NULL UNIQUE,site INTEGER NOT NULL REFERENCES sites ON DELETE CASCADE,scope TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE facts(id INTEGER PRIMARY KEY,site INTEGER NOT NULL REFERENCES sites ON DELETE CASCADE,at INTEGER NOT NULL,kind TEXT NOT NULL,
   class TEXT,name TEXT,path TEXT,src TEXT,country TEXT,device TEXT,browser TEXT,visitor TEXT,status INTEGER,value REAL,dedupe TEXT NOT NULL,UNIQUE(site,dedupe));
 CREATE INDEX facts_range ON facts(site,at);
 CREATE TABLE coverage(site INTEGER REFERENCES sites ON DELETE CASCADE,day TEXT,source TEXT,complete INTEGER NOT NULL,PRIMARY KEY(site,day,source));
 CREATE TABLE inputs(site INTEGER REFERENCES sites ON DELETE CASCADE,file TEXT,offset INTEGER,anchor TEXT,rejected INTEGER,updated INTEGER,PRIMARY KEY(site,file));`,
 `CREATE TABLE checks(site INTEGER REFERENCES sites ON DELETE CASCADE,at INTEGER,ok INTEGER NOT NULL,ms INTEGER,code INTEGER,PRIMARY KEY(site,at));
 CREATE TABLE monitors(site INTEGER PRIMARY KEY REFERENCES sites ON DELETE CASCADE,started INTEGER NOT NULL,interval INTEGER NOT NULL);
 CREATE TABLE incidents(id INTEGER PRIMARY KEY AUTOINCREMENT,site INTEGER NOT NULL REFERENCES sites ON DELETE CASCADE,kind TEXT NOT NULL,started INTEGER,opened INTEGER,ack INTEGER,recovered INTEGER,detail TEXT);
 CREATE UNIQUE INDEX active ON incidents(site,kind) WHERE recovered IS NULL;
 CREATE TABLE deployments(site INTEGER REFERENCES sites ON DELETE CASCADE,at INTEGER,version TEXT NOT NULL,PRIMARY KEY(site,at));
 CREATE TABLE costs(site INTEGER REFERENCES sites ON DELETE CASCADE,start TEXT,end TEXT,currency TEXT,nanos TEXT,project TEXT,quality TEXT,PRIMARY KEY(site,start,end));`,
 `CREATE TABLE rules(site INTEGER PRIMARY KEY REFERENCES sites ON DELETE CASCADE,fail INTEGER NOT NULL,recover INTEGER NOT NULL,slow INTEGER NOT NULL,threshold REAL NOT NULL);
 CREATE TABLE deliveries(sequence INTEGER PRIMARY KEY AUTOINCREMENT,incident INTEGER REFERENCES incidents ON DELETE CASCADE,phase TEXT,at INTEGER,UNIQUE(incident,phase));
 ALTER TABLE inputs ADD COLUMN tail TEXT;
 CREATE INDEX facts_kind ON facts(site,kind,at);`,
 `ALTER TABLE facts ADD COLUMN campaign TEXT;
 CREATE TABLE definitions(site INTEGER NOT NULL REFERENCES sites ON DELETE CASCADE,version INTEGER NOT NULL,created INTEGER NOT NULL,goal TEXT,funnel TEXT NOT NULL,PRIMARY KEY(site,version));
 INSERT INTO definitions SELECT id,1,created,json_extract(config,'$.goal'),coalesce(json_extract(config,'$.funnel'),'[]') FROM sites;
 CREATE TABLE maintenance(id INTEGER PRIMARY KEY AUTOINCREMENT,site INTEGER NOT NULL REFERENCES sites ON DELETE CASCADE,start INTEGER NOT NULL,end INTEGER NOT NULL,CHECK(end>start));
 CREATE INDEX maintenance_range ON maintenance(site,start,end);
 CREATE TABLE notices(sequence INTEGER PRIMARY KEY REFERENCES deliveries ON DELETE CASCADE,attempts INTEGER NOT NULL DEFAULT 0,retry INTEGER NOT NULL DEFAULT 0,sent INTEGER);
 CREATE TRIGGER notice_queue AFTER INSERT ON deliveries BEGIN INSERT INTO notices(sequence) VALUES(new.sequence); END;`,
 `ALTER TABLE facts ADD COLUMN identity_source TEXT CHECK(identity_source IN ('proxy','synthetic'));
 UPDATE facts SET identity_source='synthetic' WHERE visitor IS NOT NULL AND (SELECT v FROM meta WHERE k='demo')='1';`,
 `CREATE TABLE distribution(site INTEGER REFERENCES sites ON DELETE CASCADE, day TEXT, dimensions TEXT,
 views INTEGER DEFAULT 0, demos INTEGER DEFAULT 0, copies INTEGER DEFAULT 0, clicks INTEGER DEFAULT 0,
 visitors INTEGER DEFAULT 0, clicked INTEGER DEFAULT 0, converted INTEGER DEFAULT 0,
 starts INTEGER DEFAULT 0, completed INTEGER DEFAULT 0, uniques INTEGER DEFAULT 0,
 requests INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, interrupted INTEGER DEFAULT 0,
 ranges INTEGER DEFAULT 0, retries INTEGER DEFAULT 0, resumed INTEGER DEFAULT 0,
 duplicates INTEGER DEFAULT 0, bytes INTEGER DEFAULT 0, redirects INTEGER DEFAULT 0,
 PRIMARY KEY(site,day,dimensions)) WITHOUT ROWID;
 CREATE TABLE distribution_info(site INTEGER REFERENCES sites ON DELETE CASCADE, day TEXT, kind TEXT,
 data TEXT NOT NULL, PRIMARY KEY(site,day,kind)) WITHOUT ROWID;`
]
const APP_ID=0x57535453
export const VERSION=schema.length
function inspect(db){
  const {user_version:v}=db.prepare('PRAGMA user_version').get()
  const app=db.prepare('PRAGMA application_id').get().application_id
  requireThat((app===APP_ID&&v>0)||(!app&&!v&&!db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get()),'Not a Web-Stats database')
  requireThat(v<=VERSION,'This database requires a newer Web-Stats version.')
  return v
}
export function transaction(db,fn,read=false){
  db.exec(read?'BEGIN':'BEGIN IMMEDIATE')
  try{const r=fn();db.exec('COMMIT');return r}
  catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
}
export function migrate(db,to=VERSION){
  transaction(db,()=>{
    const v=inspect(db)
    requireThat(to>=v&&to<=VERSION,'Downgrade refused')
    for(let i=v;i<to;i++){
      db.exec(schema[i])
      db.exec('PRAGMA application_id='+APP_ID+'; PRAGMA user_version='+(i+1))
    }
  })
}
export function database(path,options={}){
  if(path!==':memory:'){
    mkdirSync(dirname(resolve(path)),{recursive:true,mode:0o700})
    if(!existsSync(path))closeSync(openSync(path,'wx',0o600))
  }
  const db=new DatabaseSync(path)
  try{
    db.exec('PRAGMA busy_timeout=5000;PRAGMA foreign_keys=ON;PRAGMA trusted_schema=OFF')
    const v=inspect(db)
    if(v&&v<VERSION&&!options.upgrade)throw new Problem('Back up and run the upgrade command first.')
    if(v){
      const meta=db.prepare("SELECT v FROM meta WHERE k=?")
      const zone=meta.get('zone')?.v
      if(zone){
        requireThat(!options.zone||options.zone===zone,'Database time zone differs from configuration.')
        requireThat(meta.get('demo')?.v===(options.demo?'1':'0'),'Demo and normal data must be in different databases.')
      }
    }
    if(v<VERSION)migrate(db)
    db.exec('PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA secure_delete=ON')
    const meta=k=>db.prepare('SELECT v FROM meta WHERE k=?').get(k)?.v
    const set=(k,v)=>db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run(k,String(v))
    const zone=options.zone||meta('zone')||'UTC'
    const cal=calendar(zone)
    transaction(db,()=>{
      if(!meta('zone')){set('zone',zone);set('secret',token());set('demo',options.demo?'1':'0')}
      requireThat(meta('zone')===zone,'Database time zone differs from configuration.')
      requireThat(meta('demo')===(options.demo?'1':'0'),'Demo and normal data must be in different databases.')
    })
    const retention=integer(options.retention??90,7,730)
    const site=id=>{
      const r=db.prepare('SELECT * FROM sites WHERE id=?').get(id)
      requireThat(r,'Website not found',404)
      const definitions=db.prepare('SELECT version,created,goal,funnel FROM definitions WHERE site=? ORDER BY version DESC').all(id)
        .map(row=>({...row,funnel:JSON.parse(row.funnel)}))
      return {campaigns:[],...JSON.parse(r.config),id:r.id,host:r.host,created:r.created,definitions}
    }
    const sites=()=>db.prepare('SELECT id FROM sites ORDER BY id').all().map(r=>site(r.id))
    function saveDefinition(id,cfg,version,now){
      db.prepare('INSERT INTO definitions VALUES(?,?,?,?,?)').run(id,version,now,cfg.goal,JSON.stringify(cfg.funnel))
    }
    function add(input,now=Date.now()){
      const host=hostname(input.host),cfg=settings(input)
      requireThat(!sites().some(s=>s.host===host),'Website already exists',409)
      requireThat(sites().length<50,'Website limit reached')
      const create=()=>{
        const id=db.prepare('INSERT INTO sites(host,config,created) VALUES(?,?,?)').run(host,JSON.stringify(cfg),now).lastInsertRowid
        saveDefinition(id,cfg,1,now)
        return site(id)
      }
      return db.isTransaction?create():transaction(db,create)
    }
    function configure(id,input,now=Date.now()){
      return transaction(db,()=>{
        const before=site(id)
        const cfg=settings({...before,...input,mode:before.mode,privacy:before.privacy})
        if(before.goal!==cfg.goal||JSON.stringify(before.funnel)!==JSON.stringify(cfg.funnel)){
          saveDefinition(id,cfg,before.definitions[0].version+1,now)
        }
        db.prepare('UPDATE sites SET config=? WHERE id=?').run(JSON.stringify(cfg),id)
        return site(id)
      })
    }
    const insert=db.prepare(`INSERT INTO facts(site,at,kind,class,name,path,src,country,device,browser,visitor,status,value,dedupe,campaign,identity_source)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(site,dedupe) DO NOTHING`)
    function write(f){
      return insert.run(...['site','at','kind','class','name','path','src','country','device','browser','visitor','status','value','dedupe','campaign'].map(k=>f[k]??null),
        f.visitor&&options.demo?'synthetic':f.identitySource??null).changes
    }
    return {db,cal,meta,set,secret:meta('secret'),site,sites,add,configure,retention,write,demo:!!options.demo,close:()=>db.close()}
  }catch(e){db.close();throw e}
}
export function eraseSite(s,id,expectedHost){
  requireThat(!s.demo,'Choose a fresh demo directory instead.')
  transaction(s.db,()=>{
    const site=s.site(integer(id,1,10000000))
    requireThat(site.host===expectedHost,'Supply the exact site ID and hostname to confirm erasure.')
    s.db.prepare('DELETE FROM sites WHERE id=?').run(id)
    s.db.prepare("DELETE FROM meta WHERE k GLOB ?").run('insight:'+id+':*')
    s.db.prepare('DELETE FROM meta WHERE k IN (?,?,?,?,?)').run('logs:'+id,'probe:'+id,'uiProbe:'+id,'probeSlot:'+id,'nginx:'+id)
  })
  s.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
}
export function cleanup(s,now=Date.now()){
  const {db,cal}=s,cut=now-s.retention*DAY
  transaction(db,()=>{
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now)
    db.prepare('DELETE FROM tokens WHERE expires<=?').run(now)
    for(const table of ['facts','checks','deployments'])db.prepare('DELETE FROM '+table+' WHERE at<?').run(cut)
    db.prepare('DELETE FROM incidents WHERE recovered<?').run(cut)
    db.prepare('DELETE FROM maintenance WHERE end<?').run(cut)
    db.prepare('DELETE FROM coverage WHERE day<=?').run(cal.day(cut))
    db.prepare('DELETE FROM costs WHERE end<?').run(cal.day(cut))
    db.prepare('DELETE FROM distribution WHERE day<?').run(cal.day(cut))
    db.prepare("DELETE FROM distribution_info WHERE day<>'' AND day<?").run(cal.day(cut))
    db.prepare("DELETE FROM meta WHERE k GLOB 'insight:*:week:*' AND substr(k,-10)<=?").run(cal.day(cut))
    db.prepare("DELETE FROM meta WHERE k GLOB 'insight:*:slots:*' AND substr(k,-10)<?").run(cal.day(now-2*DAY))
    db.prepare('DELETE FROM inputs WHERE updated<?').run(cut)
  })
}
export function integrity(file){
  const db=new DatabaseSync(file,{readOnly:true})
  try{
    const version=inspect(db)
    requireThat(version&&db.prepare('PRAGMA quick_check').get().quick_check==='ok'&&!db.prepare('PRAGMA foreign_key_check').get(),'Snapshot verification failed')
    return {version,sites:db.prepare('SELECT count(*) AS n FROM sites').get().n,facts:db.prepare('SELECT count(*) AS n FROM facts').get().n}
  }finally{db.close()}
}
// Keep a partial or unrestored copy invisible at the requested destination.
// Linking within one directory publishes the verified snapshot without replacing an existing file.
async function copyDatabase(source,dest,recover){
  requireThat(existsSync(source)&&![dest,dest+'-wal',dest+'-shm'].some(existsSync),'Use an existing source and new destination.')
  const stage=dest+'.stage-'+token()
  closeSync(openSync(stage,'wx',0o600))
  try{
    const original=new DatabaseSync(source,{readOnly:true})
    try{
      requireThat(inspect(original)>0,'Source is empty')
      await backup(original,stage)
    }finally{original.close()}
    const proof=integrity(stage)
    const db=new DatabaseSync(stage)
    try{
      db.exec('PRAGMA trusted_schema=OFF;PRAGMA secure_delete=ON;PRAGMA journal_mode=DELETE')
      if(recover)transaction(db,()=>{
        // Credentials in a snapshot may already have been revoked. Bootstrap a fresh owner locally.
        db.exec("DELETE FROM sessions;DELETE FROM tokens;DELETE FROM users;DELETE FROM meta WHERE k IN ('setup','setupExpires','sink','noticeStart','observerHash') OR k GLOB 'insight:*:external' OR k GLOB 'insight:*:slots:*' OR k GLOB 'insight:*:release'")
        // Restoring a snapshot must never re-authorize outbound traffic.
        db.exec("DELETE FROM meta WHERE k GLOB 'uiProbe:*' OR k GLOB 'probe:*' OR k GLOB 'probeSlot:*' OR k GLOB 'logs:*' OR k GLOB 'nginx:*'")
        if(proof.version>=4)db.exec('DELETE FROM notices')
        // Preserve the analytics key, but separate delivery IDs from the original history.
        db.prepare("INSERT OR REPLACE INTO meta VALUES('deliveryGeneration',?)").run(token())
      })
    }finally{db.close()}
    const result=integrity(stage)
    requireThat(result.sites===proof.sites&&result.facts===proof.facts,'Snapshot counts changed')
    linkSync(stage,dest)
    return result
  }finally{
    for(const suffix of ['','-shm','-wal','-journal'])rmSync(stage+suffix,{force:true})
  }
}
export const snapshot=(source,dest)=>copyDatabase(source,dest,false)
export async function restore(source,dest){
  integrity(source)
  return copyDatabase(source,dest,true)
}
