import { build } from 'esbuild'
import { mkdirSync, copyFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
mkdirSync('build/cloud', { recursive: true })
copyFileSync('dist/WarmLink.html', 'build/cloud/WarmLink.html')
await build({
  entryPoints: ['src/cloud/app.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'build/cloud/app.js',
  minify: true,
})
rmSync('build/cloud.zip', { force: true })
execFileSync('zip', ['-q', '-X', '../cloud.zip', 'app.js', 'WarmLink.html'], { cwd: 'build/cloud' })
