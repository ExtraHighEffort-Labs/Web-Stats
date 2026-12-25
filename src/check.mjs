import {get} from 'node:http'
const port=process.env.WS_PORT||4317
const host=new URL(process.env.WS_ORIGIN||'http://127.0.0.1:'+port).host
const req=get({hostname:'127.0.0.1',port,path:'/healthz',headers:{host}},res=>{
  res.resume()
  process.exitCode=res.statusCode===200?0:1
})
req.on('error',()=>{process.exitCode=1})
req.setTimeout(3000,()=>req.destroy())
