import {execFile} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import type {OpenCodeClient} from '@opencode/client'
import {officeServer,type CliFeed} from './http.ts'
import {connect} from './opencode.ts'
import {messages,resolveLanguage} from '../web/i18n/language.ts'

// The subset of @opencode/plugin/tui 2.6.7 provided by the terminal host.
type Context={
  options?:Readonly<Record<string,unknown>>
  client:OpenCodeClient
  keymap:{layer(factory:()=>{mode:'global';commands:{id:string;title:string;palette:true;slash:{name:string};run:()=>Promise<void>}[]}):void}
  ui:{
    router:{current():{type:'session';sessionID:string}|{type:'home'|'plugin'}}
    toast:{show(options:{message:string;variant:'info'|'error'}):void}
  }
}

function browser(url:string,failed:()=>void){
  const win=process.platform==='win32'
  const command=win?`${process.env.SystemRoot}\\System32\\rundll32.exe`:process.platform==='darwin'?'open':'xdg-open'
  execFile(command,win?['url.dll,FileProtocolHandler',url]:[url],{windowsHide:true},err=>{if(err)failed()}).unref()
}

export function setup(ctx:Context,launch=browser){
  const {autoOpen=true,port=5180,autoPort=true,followSession=true}=ctx.options??{}
  const text=messages[resolveLanguage('auto',Intl.DateTimeFormat().resolvedOptions().locale)]
  const toast=(message:string,variant:'info'|'error'='info')=>ctx.ui.toast.show({message,variant})
  const feed:CliFeed={run:randomUUID(),target:'',launched:0,listeners:new Set(),connect:signal=>connect(signal,ctx.client)}
  const server=officeServer(fileURLToPath(new URL('./web',import.meta.url)),feed)
  let url='',opening=false,closed=false,started=false
  function select(id:string){
    if(feed.target===id)return
    feed.target=id
    for(const route of feed.listeners)route()
  }
  function current(){
    const route=ctx.ui.router.current()
    return route.type==='session'?route.sessionID:''
  }
  async function open(){
    if(opening||closed)return
    const id=current()
    if(!id)return toast(text['cli.source'])
    started=opening=true
    try {
      select(id)
      if(!url){
        if(typeof port!=='number'||!Number.isInteger(port)||port<1||port>65535)throw Error()
        await feed.connect(AbortSignal.timeout(6000))
        if(closed)return
        async function listen(number:number){
          const ready=once(server,'listening')
          server.listen(number,'127.0.0.1')
          await ready
        }
        try{await listen(port)}catch(err){
          if(closed||autoPort!==true||(err as NodeJS.ErrnoException).code!=='EADDRINUSE')throw err
          await listen(0)
        }
        if(closed){server.close();return}
        const address=server.address()
        if(!address||typeof address==='string')throw Error()
        url=`http://127.0.0.1:${address.port}/?run=${feed.run}`
      }
      if(feed.listeners.size||Date.now()-feed.launched<4000)return toast(`DeskOps · ${url}`)
      feed.launched=Date.now()
      launch(url,()=>{feed.launched=0;if(!closed)toast(`DeskOps · ${url}`,'error')})
    }catch{
      if(!closed)toast(text['cli.failed'],'error')
    }finally{opening=false}
  }
  ctx.keymap.layer(()=>({mode:'global',commands:[{
    id:'deskops.open',title:text['host.open'],palette:true,slash:{name:'deskops'},run:open
  }]}))
  function follow(){
    if(!started){
      if(autoOpen===true&&current())void open()
    }else if(followSession===true)select(current())
  }
  const timer=setInterval(follow,400)
  follow()
  return ()=>{
    closed=true
    clearInterval(timer)
    select('')
    server.close()
    server.closeAllConnections()
  }
}

export default {id:'deskops',setup:(ctx:Context)=>setup(ctx)}
