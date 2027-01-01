// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import sharp from 'sharp'

vi.mock('$lib/server/prisma', () => ({ prisma: {} }))

import { preparePhotoForAI } from '$lib/utils/image/imageBackend'

/** @param {{ width: number, height: number, channels?: 3 | 4 }} size */
const blank = ({ width, height, channels = 3 }) =>
	sharp({ create: { width, height, channels, background: '#336699' } })

describe('preparePhotoForAI', () => {
	it('turns a phone photo upright and shrinks it', async () => {
		const sideways = await blank({ width: 400, height: 300 })
			.withMetadata({ orientation: 6 })
			.jpeg()
			.toBuffer()
		const { width, height, format } = await sharp(await preparePhotoForAI(sideways, 200)).metadata()
		expect({ width, height, format }).toEqual({ width: 150, height: 200, format: 'jpeg' })
	})

	it('converts to JPEG without enlarging', async () => {
		const png = await blank({ width: 50, height: 40, channels: 4 }).png().toBuffer()
		const { width, height, format } = await sharp(await preparePhotoForAI(png, 200)).metadata()
		expect({ width, height, format }).toEqual({ width: 50, height: 40, format: 'jpeg' })
	})
})
