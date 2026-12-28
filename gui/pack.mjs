import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Reuse the npm executable that started this script, including on Windows.
const npm = (...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args, '--ignore-scripts'], {encoding:'utf8'})
const dir = 'dist/deskops'
const pkg = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'))
assert.equal(pkg.name, 'opencode-deskops')
assert.match(pkg.version, /^\d+\.\d+\.\d+$/)
assert.ok(!pkg.private && !pkg.scripts)
assert.equal(pkg.exports['./gui-experimental'], './gui/plugin.toml')
assert.equal(pkg.exports['./tui'],'./tui.mjs')
assert.ok(readFileSync(`${dir}/gui/plugin.toml`, 'utf8').includes(`version = "${pkg.version}"`))

const expected = [
  'tui.mjs','web/index.html','web/office/manifest.json','web/office/office.png',
  ...Array.from({length:17},(_,i)=>`web/office/portrait-${i}.png`),
  ...readdirSync('dist/assets').filter(name=>/^index-[\w-]+\.(js|css)$/.test(name)).map(name=>`web/assets/${name}`),
  'package.json', 'LICENSE', 'NOTICE', 'OFL.txt', 'THIRD-PARTY.md', 'README.md',
  'gui/plugin.toml', 'gui/init.js', 'gui/scene.js', 'gui/images.js', 'gui/icons/office.svg', 'gui/atlas0.js',
  ...readdirSync(`${dir}/gui`).filter(name => /^atlas[1-9]\d*\.js$/.test(name)).map(name => `gui/${name}`)
]
const [pack] = JSON.parse(npm('pack', `./${dir}`, '--pack-destination', 'dist', '--json'))
assert.equal(pack.filename, `${pkg.name}-${pkg.version}.tgz`)
assert.deepEqual(pack.files.map(file => file.path).sort(), expected.sort())
const archive = resolve('dist', pack.filename)

// Check the files installed from the tarball without contacting the registry.
const temp = mkdtempSync(join(tmpdir(), 'deskops-pack-'))
try {
  npm('install', '--prefix', temp, '--offline', '--no-audit', '--no-fund', '--no-save', archive)
  for (const file of expected) {
    const installed = readFileSync(join(temp, 'node_modules', pkg.name, file))
    assert.ok(installed.equals(readFileSync(join(dir, file))), `Installed file differs from the build: ${file}`)
  }
} finally {
  rmSync(temp, {recursive:true, force:true})
}
const hash = createHash('sha256').update(readFileSync(archive)).digest('hex')
writeFileSync(`${archive}.sha256`, `${hash}  ${pack.filename}\n`)
console.log(`Verified: ${pack.filename}, ${expected.length} files, SHA-256 ${hash}`)
