import { credentials, seal, unseal } from '../src/privateSync.js'
import { updateMarket } from '../src/schedule.js'
import { tokyoDay } from '../src/dividends.js'
import { zenithClient } from './zenith-client.mjs'

const endpoint = 'https://kohaito-scouter.vercel.app/api/sync'
async function send(proof, op, data) {
  // Long jobs outlive a GitHub OIDC token. Obtain a fresh, audience-bound token for each operation.
  const url = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL)
  url.searchParams.set('audience', endpoint)
  const token = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN },
  })
  if (!token.ok) throw Error('identity')
  const jwt = (await token.json()).value
  if (!jwt) throw Error('identity')
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jwt, 'x-sync-proof': proof },
    body: JSON.stringify({ op, data }),
  })
  if (!response.ok) throw Error('sync')
  return response.json()
}

async function run(secret) {
  const { key, proof } = await credentials(secret)
  const { state, watch, watches = [] } = await send(proof, 'load')
  const old = state ? await unseal(key, 'state', state) : {}
  const sources = watch ? [watch, ...watches] : watches
  const codes = [...new Set((await Promise.all(sources.map((data) => unseal(key, 'watch', data)))).flat())]
  async function publish(data) {
    await send(proof, 'publish', await seal(key, 'state', data))
  }
  const result = await updateMarket({
    old,
    watch: codes,
    mode: process.env.MODE || 'auto',
    day: tokyoDay(),
    api: zenithClient(secret),
    checkpoint: publish,
  })
  if (!result) return console.log('No update due.')
  await publish(result)
  if (result.pending?.length)
    console.log('::notice::Earnings still pending. The next weekly run will resume the queue.')
  if (result.status === 'budget') console.log('::notice::Stopped at the monthly reserve.')
  else if (result.status !== 'ok') throw Error('incomplete')
  else console.log('Encrypted update saved.')
}
if (process.argv[2] === '--probe') {
  // Production deploys concurrently with CI. Retry while the new route rolls out.
  for (let i = 0; i < 10; i++) {
    try {
      const result = await send('0'.repeat(64), 'probe')
      if (result.ok) {
        console.log('Verified GitHub identity and production Blob access.')
        break
      }
    } catch {}
    if (i === 9) {
      console.error('::error::Could not verify the deployed sync endpoint.')
      process.exitCode = 1
    } else await new Promise((resolve) => setTimeout(resolve, 10000))
  }
} else if (!process.env.ZENITH_API_KEY) {
  if (
    process.env.MARKET_UPDATES_ENABLED === 'true' ||
    process.env.GITHUB_EVENT_NAME === 'workflow_dispatch'
  ) {
    console.error('::error::Updates requested but the ZENITH_API_KEY Actions secret is missing.')
    process.exitCode = 1
  } else console.log('::notice::Updates skipped. ZENITH_API_KEY is not configured.')
} else {
  run(process.env.ZENITH_API_KEY).catch((error) => {
    // Avoid logging provider URLs, responses, headers or the watch list on a public repository.
    const messages = {
      identity: 'Could not obtain a GitHub identity.',
      sync: 'Private storage unavailable.',
      incomplete: 'Update incomplete. Previous valid results retained.',
    }
    console.error(
      '::error::' + (messages[error.message] ?? 'Check the API key, provider availability and usage.'),
    )
    process.exitCode = 1
  })
}
