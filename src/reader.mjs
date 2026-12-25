import {parentPort,workerData,Worker} from 'node:worker_threads'
import {database} from './store.mjs'
import {Problem} from './core.mjs'
import {report} from './reports.mjs'

if(parentPort){
  const store=database(workerData.file,workerData.options)
  store.db.exec('PRAGMA query_only=ON')
  const revision=store.db.prepare('PRAGMA data_version')
  let last=null
  function read(scope,query,now){
    // Keep one scoped snapshot for dashboard navigation. Any external commit invalidates it.
    const key=JSON.stringify([scope,Object.entries(query).filter(([k])=>k!=='format').sort(([a],[b])=>a.localeCompare(b))])
    const version=revision.get().data_version
    if(last&&last.key===key&&last.version===version&&now>=last.result.generatedAt&&
       now-last.result.generatedAt<5000&&last.result.dates.today===store.cal.day(now))return last.result
    const result=report(store,scope,query,now)
    last=revision.get().data_version===version?{key,version,result}:null
    return result
  }
  parentPort.on('message',({id,params})=>{
    try{parentPort.postMessage({id,result:read(...params)})}
    catch(e){parentPort.postMessage({id,error:e instanceof Problem?e.message:'Unable to load the report.',status:e.status||500})}
  })
}
export function reader(file,options,onStopped=()=>{}){
  const worker=new Worker(new URL('./reader.mjs',import.meta.url),{workerData:{file,options}})
  const pending=new Map()
  let seq=0,closed=false
  function stop(){
    if(closed)return
    closed=true
    for(const {reject}of pending.values())reject(new Problem('Report worker unavailable',503))
    pending.clear()
    onStopped()
  }
  worker.on('error',stop)
  worker.on('exit',stop)
  worker.on('message',({id,error,status,result})=>{
    const entry=pending.get(id)
    pending.delete(id)
    if(entry)error?entry.reject(new Problem(error,status)):entry.resolve(result)
  })
  return {
    available:()=>!closed,
    read(...params){
      if(closed||pending.size>=12)return Promise.reject(new Problem('Reports busy. Try again later.',503))
      return new Promise((resolve,reject)=>{
        const id=++seq
        pending.set(id,{resolve,reject})
        worker.postMessage({id,params})
      })
    },
    close(){stop();return worker.terminate()}
  }
}
