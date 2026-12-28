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
