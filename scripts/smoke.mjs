import { handler } from '../build/lambda/index.mjs'
import { scenarios } from '../src/scenarios.ts'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const fixture = {
  version: '2.0',
  requestContext: { http: { method: 'POST' } },
  body: JSON.stringify(scenarios[1]),
}
const reply = await handler(fixture)
assert.equal(reply.statusCode, 200)
const { plan, baseline } = JSON.parse(reply.body)
assert.deepEqual([plan.delivered, baseline.delivered], [20, 10])
const html = readFileSync('dist/WarmLink.html', 'utf8')
assert.match(html, /<script type="module">/)
assert.match(html, /data:font\/woff2;base64,/)
assert.doesNotMatch(html, /<(?:link rel="stylesheet"|script[^>]+src=)/)
console.log(
  'Bundled Lambda returned 20 vs 10 blankets. Standalone app contains scripts, styles and fonts.',
)
