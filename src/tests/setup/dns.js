import { vi } from 'vitest'

// Tests stub `fetch` and must not depend on real DNS. safeFetch resolves hostnames before
// fetching, so resolve every hostname to a public documentation address by default.
// Tests can override with `vi.mocked(lookup).mockResolvedValueOnce(...)`.
vi.mock('node:dns/promises', () => ({
	lookup: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }])
}))

// safeFetch uses undici's fetch, so send it to the global `fetch` that tests stub.
// safeFetch.connect.test.js uses the real one.
vi.mock('undici', async (importOriginal) => ({
	...(await importOriginal()),
	fetch: (url, init) => globalThis.fetch(url, init)
}))
