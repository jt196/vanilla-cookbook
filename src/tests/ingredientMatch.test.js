// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fuse from 'fuse.js'

vi.mock('$lib/server/prisma', () => {
	const prisma = {
		ingredient: { findMany: vi.fn() },
		ingredientMatch: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
		recipe: { findUnique: vi.fn() },
		authUser: { findMany: vi.fn(async () => []) },
		$transaction: vi.fn(async (ops) => ops)
	}
	return { prisma }
})

import { prisma } from '$lib/server/prisma'
import {
	findIngredientDensity,
	manipulateIngredient,
	matchConfidence,
	normalizeMatchText
} from '$lib/utils/converter'
import { getFuseOptions } from '$lib/utils/config'
import { loadSavedMatches, matchUsersForRecipe } from '$lib/server/ingredientMatches'
import { PUT, DELETE } from '../routes/api/ingredients/match/+server.js'
import { fake } from './helpers/fake.js'

const table = [
	{ name: 'Flour (self-raising)', gramsPerCup: 125 },
	{ name: 'All-Purpose Flour', gramsPerCup: 120 },
	{ name: 'Brown sugar', gramsPerCup: 220 },
	{ name: 'Onions, chopped', gramsPerCup: 160 }
]
const fuse = new Fuse(table, getFuseOptions())

describe('normalizeMatchText', () => {
	it('folds case, whitespace, tags and edge punctuation into one key', () => {
		expect(normalizeMatchText('  Yellow   Onions, ')).toBe('yellow onions')
		expect(normalizeMatchText('<b>Brown</b> sugar')).toBe('brown sugar')
		expect(normalizeMatchText(null)).toBe('')
	})
})

describe('matchConfidence', () => {
	it('only calls a match exact when the names agree', () => {
		expect(matchConfidence('exact', 'brown sugar', 'Brown sugar')).toBe('exact')
		expect(matchConfidence('exact', 'all purpose flour', 'All-Purpose Flour')).toBe('exact')
		// Low Fuse score, wrong flour: flag it
		expect(matchConfidence('exact', 'flour', 'Flour (self-raising)')).toBe('likely')
		expect(matchConfidence('word', 'yellow onions', 'Onions, chopped')).toBe('guess')
		expect(matchConfidence('fallback', 'unobtainium', 'Water (default)')).toBe('none')
		expect(matchConfidence('confirmed', 'flour', 'All-Purpose Flour')).toBe('confirmed')
	})

	it('is attached to fuzzy results', () => {
		expect(findIngredientDensity('brown sugar', fuse).matchConfidence).toBe('exact')
		expect(findIngredientDensity('flour', fuse).matchConfidence).toBe('likely')
		expect(findIngredientDensity('unobtainium', fuse).matchConfidence).toBe('none')
		// "onions" + "chopped" searched as "chopped onions"
		expect(findIngredientDensity('onions', fuse, ['chopped']).matchConfidence).toBe('exact')
	})
})

describe('saved matches', () => {
	const saved = { flour: { ingredientName: 'All-Purpose Flour', gramsPerCup: 120 } }

	it('win over fuzzy matching', () => {
		const result = findIngredientDensity(' Flour ', fuse, [], saved)
		expect(result.ingredient).toEqual({ name: 'All-Purpose Flour', gramsPerCup: 120 })
		expect(result.matchConfidence).toBe('confirmed')
		expect(result.matchText).toBe('flour')
	})

	it('drive the conversion and carry the match fields', () => {
		const ing = { quantity: 1, unit: 'cup', ingredient: 'flour' }
		const fuzzy = manipulateIngredient(ing, 'americanVolumetric', 'metric', fuse, 'eng')
		const confirmed = manipulateIngredient(ing, 'americanVolumetric', 'metric', fuse, 'eng', saved)
		expect(fuzzy.quantity).toBe(125)
		expect(fuzzy.matchConfidence).toBe('likely')
		expect(confirmed.quantity).toBe(120)
		expect(confirmed.matchConfidence).toBe('confirmed')
		expect(confirmed.matchText).toBe('flour')
	})
})

describe('loading saved matches', () => {
	beforeEach(() => vi.clearAllMocks())

	it('lets the viewer override the recipe owner', async () => {
		vi.mocked(prisma.ingredientMatch.findMany).mockResolvedValue(
			fake([
				{ userId: 'viewer', text: 'flour', ingredientName: 'All-Purpose Flour', gramsPerCup: 120 },
				{
					userId: 'owner',
					text: 'flour',
					ingredientName: 'Flour (self-raising)',
					gramsPerCup: 125
				},
				{ userId: 'owner', text: 'sugar', ingredientName: 'Brown sugar', gramsPerCup: 220 }
			])
		)
		const matches = await loadSavedMatches(['owner', 'viewer'])
		expect(matches.flour.ingredientName).toBe('All-Purpose Flour')
		// A viewer who is also an admin listed earlier still wins
		const asAdmin = await loadSavedMatches(['viewer', 'owner', 'viewer'])
		expect(asAdmin.flour.ingredientName).toBe('All-Purpose Flour')
		expect(matches.sugar.ingredientName).toBe('Brown sugar')
	})

	it("only uses the owner's matches when the viewer can see the recipe", async () => {
		vi.mocked(prisma.recipe.findUnique).mockResolvedValue(
			fake({ userId: 'owner', is_public: false, auth_user: { publicRecipes: false } })
		)
		expect(await matchUsersForRecipe('r1', 'viewer')).toEqual(['viewer'])
		expect(await matchUsersForRecipe('r1', 'owner')).toEqual(['owner', 'owner'])
		vi.mocked(prisma.recipe.findUnique).mockResolvedValue(
			fake({ userId: 'owner', is_public: true, auth_user: { publicRecipes: false } })
		)
		expect(await matchUsersForRecipe('r1', null)).toEqual(['owner'])
	})

	it("puts admins' matches first, as defaults everyone else can override", async () => {
		vi.mocked(prisma.authUser.findMany).mockResolvedValue(fake([{ id: 'admin' }]))
		vi.mocked(prisma.recipe.findUnique).mockResolvedValue(
			fake({ userId: 'owner', is_public: true, auth_user: { publicRecipes: false } })
		)
		expect(await matchUsersForRecipe('r1', 'viewer')).toEqual(['admin', 'owner', 'viewer'])
	})
})

describe('/api/ingredients/match', () => {
	beforeEach(() => vi.clearAllMocks())

	const call = (/** @type {any} */ handler, method, body, user = { userId: 'u1' }) =>
		handler(
			fake({
				request: new Request('http://localhost/api/ingredients/match', {
					method,
					body: JSON.stringify(body)
				}),
				locals: { user }
			})
		)

	it('saves matches with the density from the table', async () => {
		vi.mocked(prisma.ingredient.findMany).mockResolvedValue(
			fake([{ name: 'All-Purpose Flour', gramsPerCup: 120 }])
		)
		const response = await call(PUT, 'PUT', {
			matches: [{ text: ' Flour ', ingredientName: 'All-Purpose Flour', gramsPerCup: 999 }]
		})
		expect(response.status).toBe(200)
		expect(prisma.ingredientMatch.upsert).toHaveBeenCalledWith({
			where: { userId_text: { userId: 'u1', text: 'flour' } },
			update: { ingredientName: 'All-Purpose Flour', gramsPerCup: 120 },
			create: { userId: 'u1', text: 'flour', ingredientName: 'All-Purpose Flour', gramsPerCup: 120 }
		})
	})

	it('rejects ingredients that are not in the table', async () => {
		vi.mocked(prisma.ingredient.findMany).mockResolvedValue(fake([]))
		const response = await call(PUT, 'PUT', {
			matches: [{ text: 'flour', ingredientName: 'Moon dust' }]
		})
		expect(response.status).toBe(400)
		expect(prisma.ingredientMatch.upsert).not.toHaveBeenCalled()
	})

	it("forgets only the user's own match", async () => {
		vi.mocked(prisma.ingredientMatch.deleteMany).mockResolvedValue(fake({ count: 1 }))
		const response = await call(DELETE, 'DELETE', { text: 'Flour' })
		expect(response.status).toBe(200)
		expect(prisma.ingredientMatch.deleteMany).toHaveBeenCalledWith({
			where: { userId: 'u1', text: 'flour' }
		})
	})

	it('requires login', async () => {
		await expect(call(DELETE, 'DELETE', { text: 'flour' }, null)).rejects.toMatchObject({
			status: 401
		})
	})
})
