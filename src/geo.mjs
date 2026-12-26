import {readFileSync,statSync} from 'node:fs'
import {isIP,BlockList} from 'node:net'
import {requireThat} from './core.mjs'
const skip=new BlockList()
for(const net of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3','2001:db8::/32']){
 const [base,prefix]=net.split('/')
 skip.addSubnet(base,+prefix,base.includes(':')?'ipv6':'ipv4')
}
function packed(addr){
 if(addr.startsWith('::ffff:')&&isIP(addr.slice(7))===4)addr=addr.slice(7)
 if(isIP(addr)===4)return skip.check(addr)?null:Buffer.from(addr.split('.').map(Number))
 if(isIP(addr)!==6||!/^([23][a-f0-9]{3}):/i.test(addr)||addr.includes('%')||addr.includes('.')||skip.check(addr,'ipv6'))return null
 const [l,r='']=addr.split('::')
 const left=l.split(':'),right=r?r.split(':'):[]
 const groups=[...left,...Array(8-left.length-right.length).fill('0'),...right]
 const buf=Buffer.alloc(16)
 groups.forEach((v,i)=>buf.writeUInt16BE(parseInt(v,16),i*2))
 return buf
}
export function countries(file){
 if(!file)return
 const info=statSync(file)
 requireThat(info.isFile()&&info.size>=12&&info.size<=128*1024**2,'Invalid local country index')
 const b=readFileSync(file),v4=b.readUInt32BE(4),v6=b.readUInt32BE(8)
 requireThat(b.toString('ascii',0,4)==='WSG1'&&b.length===12+v4*10+v6*34,'Truncated country index')
 return ip=>{
  if(typeof ip!=='string')return
  const addr=packed(ip)
  if(!addr)return
  const n=addr.length,offset=n===4?12:12+v4*10
  let l=0,r=n===4?v4:v6
  while(l<r){
   const m=(l+r)>>>1,pos=offset+m*(n*2+2)
   if(addr.compare(b,pos,pos+n)<0)r=m
   else if(addr.compare(b,pos+n,pos+2*n)>0)l=m+1
   else{
    const code=b.toString('ascii',pos+2*n,pos+2*n+2)
    return /^[A-Z]{2}$/.test(code)&&!['ZZ','XX'].includes(code)?code:undefined
   }
  }
 }
}
