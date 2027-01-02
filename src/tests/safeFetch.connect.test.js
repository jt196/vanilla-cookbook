// @vitest-environment node
import http from 'node:http'
import { lookup } from 'node:dns/promises'
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { safeFetch } from '$lib/server/safeFetch'
import { fake } from './helpers/fake.js'

// Uses real connections
vi.unmock('undici')

const PUBLIC = fake([{ address: '93.184.216.34', family: 4 }])
const LOOPBACK = fake([{ address: '127.0.0.1', family: 4 }])

describe('safeFetch connections', () => {
	/** @type {http.Server} */
	let server
	let port = 0
	const onRequest = vi.fn()

	beforeAll(async () => {
		server = http.createServer((req, res) => {
			onRequest(req.headers.host)
			res.end('internal')
		})
		await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
		port = /** @type {import('node:net').AddressInfo} */ (server.address()).port
	})

	afterAll(() => new Promise((resolve) => server.close(resolve)))

	beforeEach(() => {
		onRequest.mockClear()
		vi.mocked(lookup).mockReset()
	})

	it('checks the address when the connection is opened', async () => {
		vi.mocked(lookup).mockResolvedValueOnce(PUBLIC).mockResolvedValue(LOOPBACK)
		await expect(safeFetch(`http://changing.example:${port}/`)).rejects.toMatchObject({
			cause: { message: expect.stringMatching(/not a public address/) }
		})
		expect(lookup).toHaveBeenCalledTimes(2)
		expect(onRequest).not.toHaveBeenCalled()
	})
})
