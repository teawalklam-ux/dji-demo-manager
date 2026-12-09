import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const site = new URL('https://teawalklam-ux.github.io/dji-demo-manager/')
const assetPattern = /^assets\/[a-zA-Z0-9_.-]+\.js$/
const shaPattern = /^[a-f0-9]{40}$/
const versionPattern = /^\d+\.\d+$/

export function backendProblems(contract, metadata) {
  const versions = new Set(metadata.migrations.map(x => x.version))
  const deployed = new Map(metadata.functions.map(x => [x.slug, x]))
  return [
    ...contract.migrations.filter(v => !versions.has(v)).map(v => 'Missing migration ' + v),
    ...Object.entries(contract.functions).flatMap(([slug, min]) => {
      const f = deployed.get(slug)
      return f && f.status === 'ACTIVE' && Number.isInteger(f.version) && f.version >= min
        ? []
        : ['Missing, inactive or stale function ' + slug + ' (expected version ' + min + ' or newer)']
    }),
  ]
}

export function getAppVersion(source) {
  const version = source.match(/export const APP_VERSION\s*=\s*['"](\d+\.\d+)['"]/)?.[1]
  if (!versionPattern.test(version || '')) throw new Error('Could not read APP_VERSION')
  return version
}

async function requireOk(target) {
  const res = await fetch(target, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
    headers: { 'Cache-Control': 'no-cache' },
  })
  if (!res.ok) throw new Error(target.pathname + ' returned ' + res.status)
  return res
}

export async function releaseMain(args) {
  const [command, value] = args
  if (command === 'backend') {
    const contract = JSON.parse(await readFile('ops/release-contract.json', 'utf8'))
    const metadata = JSON.parse(await readFile(value, 'utf8'))
    const problems = backendProblems(contract, metadata)
    if (problems.length) throw new Error(problems.join('; '))
    console.log('Production backend satisfies the release contract')
    return
  }
  if (!shaPattern.test(value || '')) throw new Error('Expected a full Git commit SHA')
  const version = getAppVersion(await readFile('src/lib/version.ts', 'utf8'))
  if (command === 'write') {
    const html = await readFile('dist/index.html', 'utf8')
    const candidates = [...html.matchAll(/\bsrc="\/dji-demo-manager\/(assets\/[^"]+\.js)"/g)]
    const asset = candidates[0]?.[1]
    if (candidates.length !== 1 || !assetPattern.test(asset || '')) throw new Error('Could not identify built entry script')
    await writeFile('dist/release.json', JSON.stringify({ commit: value, version, asset }) + '\n')
    console.log('Wrote release manifest for ' + version)
    return
  }
  if (command !== 'live') throw new Error('Usage: verify-release.mjs write|live <commit> or backend <metadata.json>')
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const releaseUrl = new URL('release.json', site)
      releaseUrl.searchParams.set('probe', value + '-' + attempt)
      const manifest = await (await requireOk(releaseUrl)).json()
      if (manifest.commit !== value || manifest.version !== version || !assetPattern.test(manifest.asset || '')) {
        throw new Error('Published release manifest does not match the commit and version')
      }
      const index = await (await requireOk(new URL('?release=' + value, site))).text()
      if (!index.includes('src="' + site.pathname + manifest.asset + '"')) throw new Error('Published index references a different build')
      const asset = await requireOk(new URL(manifest.asset, site))
      if (!/(javascript|ecmascript)/i.test(asset.headers.get('content-type') || '')) throw new Error('Published script has incorrect type')
      await asset.arrayBuffer()
      console.log('Pages version and hashed entry asset confirmed: ' + version)
      return
    } catch (err) {
      if (attempt === 6) throw err
      await new Promise(r => setTimeout(r, 10000))
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  releaseMain(process.argv.slice(2)).catch(err => {
    console.error(err.message)
    process.exitCode = 1
  })
}
