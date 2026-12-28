import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { officeServer } from './http.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const port = Number(process.env.DESKOPS_PORT ?? 5180)
const current = process.env.OPENCODE_URL && (process.env.OPENCODE_SESSION_ID || process.env.DESKOPS_ROOT)
const dev=!process.argv.includes('--production')
const server = officeServer('dist',current,dev?(req,res)=>vite!.middlewares(req,res):undefined)
const vite = dev ? await (await import('vite')).createServer({
  root:'src/web', envDir:false, server: {
    middlewareMode:true, cors:false, hmr:{ server },
    fs:{ allow:[resolve('src/web'),resolve('src/shared.ts'),resolve('media/design/logo.svg'),resolve('node_modules')] }
  }
}) : undefined
server.listen(port,'127.0.0.1',()=>console.log(`DeskOps · http://127.0.0.1:${port}`))
