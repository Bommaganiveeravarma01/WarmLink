// A single local preview for judges, including fonts. Keep the normal Vite build too.
import { readFileSync as read, writeFileSync } from 'node:fs'
const load = (path) => read('dist/' + path, 'utf8')
let html = load('index.html')
  .replace(
    /<script [^>]*src="([^"]+)"[^>]*><\/script>/,
    (_, src) =>
      '<script type="module">' + load(src).replaceAll('</script', '<\\/script') + '</script>',
  )
  .replace(
    /<link rel="stylesheet" [^>]*href="([^"]+)"[^>]*>/,
    (_, src) => '<style>' + load(src) + '</style>',
  )
if (html.includes('./assets/')) throw Error('Unexpected external asset in standalone page')
const credits = read('THIRD_PARTY_NOTICES.txt', 'utf8')
writeFileSync('dist/THIRD_PARTY_NOTICES.txt', credits)
writeFileSync(
  'dist/WarmLink.html',
  html + '\n<!-- \n' + credits.replaceAll('-->', '-- >') + '\n-->\n',
)
