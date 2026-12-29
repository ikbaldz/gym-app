// Dev-only code must not reach the production build.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const files = readdirSync('dist', { recursive: true }).filter((f) => /\.(js|css|html)$/.test(f))
if (files.length === 0) throw new Error('dist is empty')
const leaked = files.filter((f) => /dev-kit-only|kit-swatch|dev-seed/.test(readFileSync(join('dist', f), 'utf8')))
if (leaked.length) throw new Error(`dev-only code in the build: ${leaked.join(', ')}`)
if (!files.some((f) => readFileSync(join('dist', f), 'utf8').includes('6rF9stvfOjbYK7ybzq_hNkguHjRXAdLj7nOMnN4OX1g'))) throw new Error('the owner\'s public key is missing from the build')
console.log(`dist check: ${files.length} files, no dev-only code`)
