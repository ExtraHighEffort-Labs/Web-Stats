import {createHash,createHmac,randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {isIP} from 'node:net'

export class Problem extends Error {
  constructor(message,status=400){super(message);this.status=status}
}
export function requireThat(ok,msg='Invalid request',status=400){
  if(!ok)throw new Problem(msg,status)
}
export const token=()=>randomBytes(32).toString('base64url')
export const hash=value=>createHash('sha256').update(value).digest('hex')
export const mac=(key,value)=>createHmac('sha256',key).update(value).digest('base64url')
export async function passwordKey(password,salt){
  requireThat(typeof password==='string'&&password.length>=14&&Buffer.byteLength(password)<=256,'Use 14 to 256 characters.')
  return (await promisify(scrypt)(password,salt,64,{N:131072,r:8,p:1,maxmem:160*1024*1024})).toString('hex')
}
export function same(a,b){
  return typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
}
export function hostname(host){
  requireThat(typeof host==='string'&&host.length<=253,'Invalid hostname')
  host=host.toLowerCase()
  requireThat(!isIP(host)&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host),'Use a domain without a protocol, port or path.')
  return host
}
export function dayString(day){
  requireThat(typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day,'Invalid calendar date')
  return day
}
export const DAY=86400000
export const shift=(d,n)=>new Date(Date.parse(d)+n*DAY).toISOString().slice(0,10)
export const span=(a,b)=>1+(Date.parse(b)-Date.parse(a))/DAY
export function calendar(zone='UTC'){
  const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'})
  function day(ms){return zone==='UTC'?new Date(ms).toISOString().slice(0,10):fmt.format(ms)}
  const cache=new Map()
  function midnight(date){
    if(zone==='UTC')return Date.parse(date)
    if(cache.has(date))return cache.get(date)
    let lo=Date.parse(date)-DAY,hi=lo+2*DAY
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2)
      if(day(mid)<date)lo=mid+1
      else hi=mid
    }
    if(cache.size>1000)cache.clear()
    cache.set(date,lo)
    return lo
  }
  return {zone,day,midnight}
}
export function timestamp(value,now,retention){
  const ms=typeof value==='number'?value:typeof value==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(value)?Date.parse(value):NaN
  requireThat(Number.isSafeInteger(ms)&&ms<=now+30000&&ms>=now-retention*DAY,'Timestamp outside retention or in the future')
  return ms
}
export function integer(value,min,max){
  requireThat(Number.isSafeInteger(value)&&value>=min&&value<=max,'Invalid numeric setting')
  return value
}
export function list(input,valid,max=64){
  requireThat(Array.isArray(input)&&input.length<=max&&input.every(x=>typeof x==='string'&&valid(x)),'Invalid list value')
  return [...new Set(input)]
}
export const validEvent=s=>/^[a-z][a-z0-9_]{0,39}$/.test(s)&&!['constructor','prototype'].includes(s)
export const validPath=s=>s.length<=120&&/^\/(?:(?:[a-z][a-z0-9_-]{0,38}|:id)(?:\/(?:[a-z][a-z0-9_-]{0,38}|:id))*)?$/.test(s)
export function settings(input={}){
  const mode=input.mode??'logs',privacy=input.privacy??'counts'
  requireThat(['logs','browser','both'].includes(mode)&&['counts','daily'].includes(privacy),'Invalid collection mode')
  const routes=list(input.routes??['/','/pricing','/docs','/about'],validPath)
  const events=list(input.events??['signup','activate'],validEvent,30)
  const funnel=input.funnel??events.slice(0,3)
  requireThat(Array.isArray(funnel)&&funnel.length<=6&&funnel.every(e=>events.includes(e))&&new Set(funnel).size===funnel.length,'Use one to six distinct allowed funnel steps.')
  const goal=input.goal===undefined?(events.at(-1)??null):input.goal
  requireThat(goal===null||events.includes(goal),'Choose an allowed event.')
  const referrers=list(input.referrers??[],s=>hostname(s)===s)
  const refMap=Object.fromEntries(referrers.map(s=>[s,s]))
  const campaigns=list(input.campaigns??[],s=>/^[a-z][a-z0-9_-]{0,47}$/.test(s),32)
  const auto=list(input.auto??[],e=>events.includes(e)&&['contact_click','form_submit','outbound_click','app_open','visible_30s','article_open'].includes(e))
  return {mode,privacy,discover:input.discover===true,auto,routes,events,goal,funnel,campaigns,referrers:Object.keys(refMap)}
}
export function dateRange(query,cal,now,maxDays=90){
  const today=cal.day(now)
  const to=dayString(query.to??shift(today,-1)),from=dayString(query.from??shift(to,-29))
  const n=span(from,to)
  requireThat(n>=1&&n<=maxDays&&to<=today,'Choose up to 90 days ending no later than today.')
  return {today,from,to,n,days:Array.from({length:n},(_,i)=>shift(from,i))}
}
export const percentile=(values,q)=>values.length?[...values].sort((a,b)=>a-b)[Math.ceil(values.length*q)-1]:null
export const rate=(a,b)=>a==null||!b?null:100*a/b
export const total=(rows,k)=>rows.reduce((n,r)=>n+r[k],0)
