// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('$lib/utils/ai', () => ({ editRecipeWithLLM: vi.fn() }))
vi.mock('$lib/server/aiHelpers', () => ({ resolveAIConfig: vi.fn() }))

import { editRecipeWithLLM } from '$lib/utils/ai'
import { resolveAIConfig } from '$lib/server/aiHelpers'
import {
	buildRecipeEditPrompt,
	diffLines,
	MAX_INSTRUCTION,
	MAX_RECIPE,
	pickRecipeText,
	readRecipeEdit
} from '$lib/utils/recipeEdit'
import { POST } from '../routes/api/recipe/edit/+server.js'
import { fake } from './helpers/fake.js'

const recipe = {
	uid: 'r1',
	userId: 'u1',
	name: 'Pancakes',
	ingredients: '2 eggs\n200ml milk',
	directions: 'Whisk the {eggs}.\n\nFry.',
	notes: 'Best warm.',
	cook_time: null,
	source_url: 'https://example.com'
}

describe('pickRecipeText', () => {
	it('keeps only filled-in editable text', () => {
		expect(pickRecipeText(recipe)).toEqual({
			name: 'Pancakes',
			ingredients: '2 eggs\n200ml milk',
			directions: 'Whisk the {eggs}.\n\nFry.',
			notes: 'Best warm.'
		})
	})
})

describe('buildRecipeEditPrompt', () => {
	it('includes the recipe JSON, the instruction and the summary language', () => {
		const prompt = buildRecipeEditPrompt({
			recipe: pickRecipeText(recipe),
			instruction: 'Make it vegan',
			language: 'deu'
		})
		expect(prompt).toContain('"ingredients": "2 eggs\\n200ml milk"')
		expect(prompt).toContain('"""Make it vegan"""')
		expect(prompt).toContain('Deutsch')
	})
})

describe('readRecipeEdit', () => {
	const read = (/** @type {any} */ changes) =>
		readRecipeEdit({ changes, summary: 'Done.' }, recipe)?.changes

	it('keeps changed fields and drops unchanged and unknown ones', () => {
		expect(
			read({ name: 'Vegan pancakes', notes: 'Best warm. ', userId: 'u2', source_url: 'x' })
		).toEqual({ name: 'Vegan pancakes' })
	})

	it('accepts lists and numbers as text, and ignores other types', () => {
		expect(read({ ingredients: ['1 banana', '200ml oat milk'], servings: 4, notes: {} })).toEqual({
			ingredients: '1 banana\n200ml oat milk',
			servings: '4'
		})
	})

	it('can clear optional fields but never the name, ingredients or directions', () => {
		expect(read({ notes: '', name: '', ingredients: null, directions: [] })).toEqual({ notes: '' })
	})

	it('rejects answers that were cut off or have the wrong shape', () => {
		expect(readRecipeEdit({ changes: { name: 'Vegan pancakes' } }, recipe)).toBeNull()
		expect(readRecipeEdit({ changes: [], summary: 'Done.' }, recipe)).toBeNull()
		expect(readRecipeEdit({ summary: 'Done.' }, recipe)).toBeNull()
		expect(readRecipeEdit(null, recipe)).toBeNull()
	})
})

describe('diffLines', () => {
	it('shows a changed line as removed then added, ignoring blank lines', () => {
		expect(
			diffLines('2 eggs\n200ml milk\n1 tsp salt', '2 eggs\n\n200ml oat milk\n1 tsp salt')
		).toEqual([
			{ type: 'same', text: '2 eggs' },
			{ type: 'removed', text: '200ml milk' },
			{ type: 'added', text: '200ml oat milk' },
			{ type: 'same', text: '1 tsp salt' }
		])
	})

	it('handles empty text on either side', () => {
		expect(diffLines(null, 'a')).toEqual([{ type: 'added', text: 'a' }])
		expect(diffLines('a', '')).toEqual([{ type: 'removed', text: 'a' }])
	})
})

describe('POST /api/recipe/edit', () => {
	/**
	 * @param {any} body
	 * @param {any} [user]
	 */
	const post = (body, user = { userId: 'u1', language: 'fra' }) =>
		POST(fake({ request: { json: async () => body }, locals: { user } }))

	beforeEach(() => {
		vi.clearAllMocks()
		vi.mocked(resolveAIConfig).mockReturnValue({ ok: true, provider: 'openai', model: 'm' })
		vi.mocked(editRecipeWithLLM).mockResolvedValue({
			changes: { name: 'Vegan pancakes' },
			summary: 'Made it vegan.'
		})
	})

	it('sends only the recipe text and returns the changes', async () => {
		const response = await post({ recipe, instruction: ' Make it vegan ' })
		expect(response.status).toBe(200)
		expect(await response.json()).toEqual({
			changes: { name: 'Vegan pancakes' },
			summary: 'Made it vegan.'
		})
		expect(editRecipeWithLLM).toHaveBeenCalledWith({
			recipe: pickRecipeText(recipe),
			instruction: 'Make it vegan',
			provider: 'openai',
			model: 'm',
			language: 'fra'
		})
	})

	it('needs a login', async () => {
		await expect(post({ recipe, instruction: 'x' }, null)).rejects.toMatchObject({ status: 401 })
		expect(editRecipeWithLLM).not.toHaveBeenCalled()
	})

	it('refuses missing or oversized input without calling the AI', async () => {
		expect((await post({ recipe, instruction: ' ' })).status).toBe(400)
		expect((await post({ recipe: {}, instruction: 'x' })).status).toBe(400)
		expect((await post(null)).status).toBe(400)
		const long = { ...recipe, notes: 'x'.repeat(MAX_RECIPE) }
		expect((await post({ recipe: long, instruction: 'x' })).status).toBe(413)
		expect((await post({ recipe, instruction: 'x'.repeat(MAX_INSTRUCTION + 1) })).status).toBe(413)
		expect(editRecipeWithLLM).not.toHaveBeenCalled()
	})

	it('returns 422 for a cut-off answer and 500 when the AI fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		vi.mocked(editRecipeWithLLM).mockResolvedValueOnce({ changes: { name: 'Vegan' } })
		expect((await post({ recipe, instruction: 'x' })).status).toBe(422)
		vi.mocked(editRecipeWithLLM).mockRejectedValueOnce(new Error('LLM request failed'))
		expect((await post({ recipe, instruction: 'x' })).status).toBe(500)
	})
})
