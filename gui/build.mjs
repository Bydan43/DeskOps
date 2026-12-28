import { build } from 'vite'
import { build as bundle } from 'esbuild'
import { appendFile, copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises'

const dir = 'dist/deskops/gui'
const manifestText = await readFile('gui/plugin.toml', 'utf8')
const version = manifestText.match(/^version\s*=\s*"(\d+\.\d+\.\d+)"\s*$/m)?.[1]
const description = manifestText.match(/^description\s*=\s*"([^"\r\n]+)"\s*$/m)?.[1]
if (!version) throw Error('Set a version in X.Y.Z format in gui/plugin.toml')
if (!description) throw Error('Set a description in gui/plugin.toml')
if (process.env.CI_COMMIT_TAG && process.env.CI_COMMIT_TAG !== `v${version}`) {
  throw Error(`This plugin version requires tag v${version}`)
}
const result = await build({
  root: 'src/web', envDir: false,
  build: {
    outDir: '../../dist', emptyOutDir: true, assetsInlineLimit: 100000, chunkSizeWarningLimit: 1024,
    rolldownOptions: { output: { codeSplitting: false } },
    license: { fileName: 'deskops/THIRD-PARTY.md' }
  }
})
const files = result.output
const app = files.find(f => f.isEntry).code
const css = files.find(f => f.fileName.endsWith('.css')).source
await mkdir(`${dir}/icons`, {recursive:true})
await copyFile('media/design/logo.svg',`${dir}/icons/office.svg`)
const repo = process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_REPOSITORY
await writeFile('dist/deskops/package.json',JSON.stringify({
  name:'opencode-deskops',version,description,
  license:'SEE LICENSE IN NOTICE',
  ...(repo && {repository:{type:'git',url:`git+https://github.com/${repo}.git`}}),
  files:['gui','tui.mjs','web','NOTICE','OFL.txt','THIRD-PARTY.md'],
  exports:{'./gui-experimental':'./gui/plugin.toml','./tui':'./tui.mjs'}
},null,2)+'\n')
await copyFile('gui/README.md','dist/deskops/README.md')
await copyFile('node_modules/@fontsource/ibm-plex-mono/LICENSE','dist/deskops/OFL.txt')
for (const name of ['LICENSE','NOTICE']) await copyFile(name,`dist/deskops/${name}`)
await copyFile('gui/plugin.toml', `${dir}/plugin.toml`)
await bundle({
  entryPoints:['src/server/tui.ts'],outfile:'dist/deskops/tui.mjs',platform:'node',
  bundle:true,format:'esm',target:'es2023'
})
const license=await readFile('gui/LICENSE','utf8')
await appendFile('dist/deskops/THIRD-PARTY.md',`\n## @opencode/client - ${JSON.parse(await readFile('node_modules/@opencode/client/package.json','utf8')).version}\n\n${license.slice(license.indexOf('MIT License'))}`)
for(const name of ['assets','office','index.html'])await cp(`dist/${name}`,`dist/deskops/web/${name}`,{recursive:true})
await bundle({
  entryPoints: ['gui/init.cts'], outfile: `${dir}/init.js`, platform: 'neutral',
  bundle: true, format: 'cjs', target: 'es2021', external: ['@opencode/*','./scene.js','./images.js']
})
const manifest = JSON.parse(await readFile('dist/office/manifest.json', 'utf8'))
const png = async name => 'data:image/png;base64,' + (await readFile(`dist/office/${name}`)).toString('base64')
const atlas = await png(manifest.atlas)
const parts = []
for (let offset=0;offset<atlas.length;offset+=1500000) {
  const file = `atlas${parts.length}.js`
  await writeFile(`${dir}/${file}`, `module.exports = ${JSON.stringify(atlas.slice(offset,offset+1500000))}\n`)
  parts.push(`require('./${file}')`)
}
const portraits = await Promise.all(Array.from({length:17}, (_,i) => png(`portrait-${i}.png`)))
for (const [name, data] of Object.entries({scene:{app,css}, images:{manifest,portraits}})) {
  let body = `module.exports = ${JSON.stringify(data)}\n`
  // Desktop limits each module to 2 MiB.
  if(name==='images') body+=`module.exports.atlas = ${parts.join('+')}\n`
  if (Buffer.byteLength(body) >= 2*1024*1024) throw Error(`Module ${name} exceeds the Desktop size limit`)
  await writeFile(`${dir}/${name}.js`, body)
}
