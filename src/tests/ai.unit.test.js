import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import {
	parseLLMJsonOutput,
	translateRecipeWithLLM,
	extractRecipeWithLLM,
	generateRecipeWithLLM,
	runRecipePromptWithLLM
} from '$lib/utils/ai.js'

// Read env live from process.env so vi.stubEnv applies (and the local .env can't leak in)
vi.mock('$env/dynamic/private', () => ({ env: process.env }))

// Spoof the LangChain OpenAI client — each describe block configures invoke via mockImplementation
vi.mock('@langchain/openai', () => ({
	ChatOpenAI: vi.fn()
}))

import { ChatOpenAI } from '@langchain/openai'
import {
	getAvailableAiProviders,
	resolveProviderSelection,
	providerSupports,
	getAvailableEmbeddingProviders,
	resolveEmbeddingProvider,
	resolveEmbeddingModel
} from '$lib/utils/llmModels.js'
import {
	providerMeta,
	providerNames,
	embeddingProviderNames,
	imageProviderNames,
	mockEnvWithProviders
} from './fixtures/llm-providers.js'

import { fake } from './helpers/fake.js'
const fixturesDir = join(process.cwd(), 'src/tests/fixtures/llm-output')

function loadFixture(filename) {
	return readFileSync(join(fixturesDir, filename), 'utf-8')
}

describe('parseLLMJsonOutput', () => {
	beforeEach(() => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		vi.spyOn(console, 'log').mockImplementation(() => {})
	})

	afterEach(() => {
		vi.restoreAllMocks()
	})

	it('parses clean JSON correctly', () => {
		const input = loadFixture('clean.json')
		const result = parseLLMJsonOutput(input)

		expect(result.name).toBe('Test Recipe')
		expect(result.author).toBe('Test Author')
		expect(result.ingredients).toHaveLength(3)
		expect(result.instructions).toHaveLength(2)
	})

	it('handles markdown-fenced JSON', () => {
		const input = loadFixture('markdown-fenced.txt')
		const result = parseLLMJsonOutput(input)

		expect(result.name).toBe('Fenced Recipe')
		expect(result.author).toBe('Markdown Author')
		expect(result.ingredients).toContain('200g sugar')
	})

	it('handles trailing commas', () => {
		const input = loadFixture('trailing-comma.json')
		const result = parseLLMJsonOutput(input)

		expect(result.name).toBe('Trailing Comma Recipe')
		expect(result.ingredients).toHaveLength(2)
		expect(result.instructions).toHaveLength(2)
	})

	it('repairs truncated array', () => {
		const input = loadFixture('truncated-array.json')
		const result = parseLLMJsonOutput(input)

		expect(result.name).toBe('Truncated Array Recipe')
		expect(result.ingredients).toContain('100g flour')
	})

	it('repairs truncated object', () => {
		const input = loadFixture('truncated-object.json')
		const result = parseLLMJsonOutput(input)

		expect(result.name).toBe('Truncated Object Recipe')
		expect(result.ingredients).toHaveLength(2)
	})

	it('extracts JSON from extra content', () => {
		const input = loadFixture('extra-content.txt')
		const result = parseLLMJsonOutput(input)

		expect(result.name).toBe('Extra Content Recipe')
		expect(result.ingredients).toContain('1 onion')
	})

	it('handles empty input', () => {
		expect(() => parseLLMJsonOutput('')).toThrow()
		expect(() => parseLLMJsonOutput(null)).toThrow()
		expect(() => parseLLMJsonOutput(undefined)).toThrow()
	})

	it('handles whitespace-only input', () => {
		expect(() => parseLLMJsonOutput('   \n\t  ')).toThrow()
	})

	it('handles completely invalid input', () => {
		expect(() => parseLLMJsonOutput('This is not JSON at all')).toThrow()
	})

	it('preserves nutrition object', () => {
		const input = loadFixture('recipe-complete.json')
		const result = parseLLMJsonOutput(input)

		expect(result.nutrition).toBeDefined()
		expect(result.nutrition.calories).toBe('350')
		expect(result.nutrition.protein).toBe('35g')
	})

	it('handles partial recipe with empty fields', () => {
		const input = loadFixture('recipe-partial.json')
		const result = parseLLMJsonOutput(input)

		expect(result.name).toBe('Partial Recipe')
		expect(result.author).toBe('')
		expect(result.ingredients).toHaveLength(1)
		expect(result.instructions).toHaveLength(0)
	})

	it('handles recipe with non-standard field names', () => {
		const input = loadFixture('recipe-invalid.json')
		const result = parseLLMJsonOutput(input)

		expect(result.title).toBe('Wrong Field Name')
		expect(result.ingredients).toBeUndefined()
	})
})

describe('getAvailableAiProviders', () => {
	it('returns empty array when no keys configured', () => {
		const result = getAvailableAiProviders({})
		expect(result).toEqual([])
	})

	for (const meta of providerMeta) {
		it(`returns ${meta.value} when ${meta.envVar} is set`, () => {
			const env = mockEnvWithProviders(meta.value)
			const result = getAvailableAiProviders(fake(env))
			expect(result).toContain(meta.value)
		})
	}

	it('returns multiple providers when multiple keys set', () => {
		const env = mockEnvWithProviders(...providerNames)
		const result = getAvailableAiProviders(fake(env))
		for (const name of providerNames) {
			expect(result).toContain(name)
		}
		expect(result).toHaveLength(providerNames.length)
	})

	it('ignores empty string values', () => {
		const env = { [providerMeta[0].envVar]: '' }
		const result = getAvailableAiProviders(env)
		expect(result).not.toContain(providerMeta[0].value)
	})
})

describe('resolveProviderSelection', () => {
	it('returns null when no providers available', () => {
		const result = resolveProviderSelection(providerNames[0], [])
		expect(result.provider).toBeNull()
		expect(result.selectedProvider).toBe(providerNames[0])
		expect(result.selectedProviderConfigured).toBe(false)
	})

	it('returns preferred provider when available', () => {
		const [first, second] = providerNames
		const result = resolveProviderSelection(second, [first, second])
		expect(result.provider).toBe(second)
		expect(result.selectedProvider).toBe(second)
		expect(result.selectedProviderConfigured).toBe(true)
	})

	it('falls back to first available when preferred not available', () => {
		const [first, second, third] = providerNames
		const result = resolveProviderSelection(second, [first, third])
		expect(result.provider).toBe(first)
		expect(result.selectedProvider).toBe(second)
		expect(result.selectedProviderConfigured).toBe(false)
	})

	it('returns first available when no preference', () => {
		const [first, second] = providerNames
		const result = resolveProviderSelection(null, [second, first])
		expect(result.provider).toBe(second)
		expect(result.selectedProvider).toBeNull()
	})

	it('handles undefined preference', () => {
		const result = resolveProviderSelection(undefined, [providerNames[0]])
		expect(result.provider).toBe(providerNames[0])
	})
})

describe('providerSupports', () => {
	for (const name of providerNames) {
		it(`supports chat for ${name}`, () => {
			expect(providerSupports(name, 'chat')).toBe(true)
		})
	}

	for (const name of imageProviderNames) {
		it(`supports image analysis for ${name}`, () => {
			expect(providerSupports(name, 'image')).toBe(true)
		})
	}

	for (const name of providerNames.filter((p) => !imageProviderNames.includes(p))) {
		it(`does not support image analysis for ${name}`, () => {
			expect(providerSupports(name, 'image')).toBe(false)
		})
	}

	it('does not support image generation for anthropic', () => {
		expect(providerSupports('anthropic', 'imageGeneration')).toBe(false)
	})

	it('matches embedding support to embeddingProviderNames', () => {
		for (const name of providerNames) {
			expect(providerSupports(name, 'embedding')).toBe(embeddingProviderNames.includes(name))
		}
	})

	it('returns false for unknown provider', () => {
		expect(providerSupports('unknown', 'chat')).toBe(false)
	})
})

describe('getAvailableEmbeddingProviders', () => {
	it('returns empty array when no keys configured', () => {
		const result = getAvailableEmbeddingProviders({})
		expect(result).toEqual([])
	})

	for (const name of embeddingProviderNames) {
		it(`returns ${name} for embedding when configured`, () => {
			const env = mockEnvWithProviders(name)
			const result = getAvailableEmbeddingProviders(fake(env))
			expect(result).toContain(name)
		})
	}

	for (const name of providerNames.filter((p) => !embeddingProviderNames.includes(p))) {
		it(`does not include ${name} (no embedding support)`, () => {
			const env = mockEnvWithProviders(name)
			const result = getAvailableEmbeddingProviders(fake(env))
			expect(result).not.toContain(name)
		})
	}
})

describe('resolveEmbeddingProvider', () => {
	it('returns null when no providers available', () => {
		const result = resolveEmbeddingProvider(embeddingProviderNames[0], {})
		expect(result).toBeNull()
	})

	it('returns preferred provider when available', () => {
		const name = embeddingProviderNames[0]
		const env = mockEnvWithProviders(name)
		const result = resolveEmbeddingProvider(name, fake(env))
		expect(result).toBe(name)
	})

	it('returns first available when no preference', () => {
		const env = mockEnvWithProviders(...embeddingProviderNames)
		const result = resolveEmbeddingProvider(null, fake(env))
		expect(embeddingProviderNames).toContain(result)
	})

	it('returns null when preferred provider not configured', () => {
		const [first, second] = embeddingProviderNames
		const env = mockEnvWithProviders(first)
		const result = resolveEmbeddingProvider(second, fake(env))
		expect(result).toBeNull()
	})
})

describe('resolveEmbeddingModel', () => {
	it('returns preferred model when provided', () => {
		const result = resolveEmbeddingModel(fake(embeddingProviderNames[0]), 'custom-model')
		expect(result).toBe('custom-model')
	})

	// openai_compatible deliberately has no default (see openaiCompatible.test.js)
	for (const name of embeddingProviderNames.filter((p) => p !== 'openai_compatible')) {
		it(`returns non-null default model for ${name}`, () => {
			const result = resolveEmbeddingModel(fake(name), null)
			expect(result).toBeTruthy()
		})
	}
})

describe('translateRecipeWithLLM', () => {
	const mockRecipe = {
		name: "Chef John's Fresh Salmon Cakes",
		author: 'Chef John',
		ingredients: ['1 pound fresh wild salmon'],
		instructions: ['Flake the salmon into a bowl.']
	}

	const translatedRecipe = {
		name: 'Saumon en galettes',
		author: 'Chef Jean',
		ingredients: ['500g de saumon sauvage frais'],
		instructions: ['Émietter le saumon dans un bol.']
	}

	beforeEach(() => {
		vi.stubEnv('OPENAI_API_KEY', 'test-key')
		vi.stubEnv('LLM_TEXT_MODEL', 'test-text-model')
		vi.spyOn(console, 'error').mockImplementation(() => {})
		vi.spyOn(console, 'log').mockImplementation(() => {})
		vi.mocked(ChatOpenAI).mockImplementation(function () {
			return {
				invoke: vi.fn().mockResolvedValue({ content: JSON.stringify(translatedRecipe) })
			}
		})
	})

	afterEach(() => {
		vi.unstubAllEnvs()
		vi.restoreAllMocks()
	})

	it('translates a recipe to the target language without error', async () => {
		const result = await translateRecipeWithLLM({
			recipe: mockRecipe,
			provider: 'openai',
			model: 'gpt-4o-mini',
			language: 'fra'
		})

		expect(result.name).toBe('Saumon en galettes')
		expect(result.ingredients).toHaveLength(1)
	})
})

describe('extractRecipeWithLLM', () => {
	const extractedRecipe = {
		name: "Chef John's Fresh Salmon Cakes",
		author: 'Chef John',
		ingredients: ['1 pound fresh wild salmon', '1/4 cup bread crumbs'],
		instructions: ['Flake the salmon.', 'Mix with bread crumbs.', 'Form into cakes and pan-fry.']
	}

	beforeEach(() => {
		vi.stubEnv('OPENAI_API_KEY', 'test-key')
		vi.stubEnv('LLM_TEXT_MODEL', 'test-text-model')
		vi.spyOn(console, 'error').mockImplementation(() => {})
		vi.spyOn(console, 'log').mockImplementation(() => {})
		vi.mocked(ChatOpenAI).mockImplementation(function () {
			return {
				invoke: vi.fn().mockResolvedValue({ content: JSON.stringify(extractedRecipe) })
			}
		})
	})

	afterEach(() => {
		vi.unstubAllEnvs()
		vi.restoreAllMocks()
	})

	it('extracts a recipe from plain text', async () => {
		const result = await extractRecipeWithLLM({
			provider: 'openai',
			type: 'text',
			content: 'Salmon Cakes: mix 1 pound salmon with 1/4 cup bread crumbs, form into cakes.'
		})

		expect(result.name).toBe("Chef John's Fresh Salmon Cakes")
		expect(result.ingredients).toHaveLength(2)
		expect(result.instructions).toHaveLength(3)
	})

	it('extracts a recipe from HTML content', async () => {
		const result = await extractRecipeWithLLM({
			provider: 'openai',
			type: 'html',
			content: '<html><body><h1>Salmon Cakes</h1></body></html>',
			url: 'https://example.com/salmon-cakes'
		})

		expect(result.name).toBe("Chef John's Fresh Salmon Cakes")
		expect(result.ingredients).toHaveLength(2)
	})

	it('sends each photo as its own JPEG, in order', async () => {
		vi.stubEnv('LLM_IMAGE_MODEL', 'test-image-model')
		const invoke = vi.fn().mockResolvedValue({ content: JSON.stringify(extractedRecipe) })
		vi.mocked(ChatOpenAI).mockImplementation(function () {
			return fake({ invoke })
		})

		await extractRecipeWithLLM({
			provider: 'openai',
			type: 'image',
			images: [Buffer.from('one'), Buffer.from('two')]
		})

		const [prompt, ...photos] = invoke.mock.calls[0][0].at(-1).content
		expect(prompt.text).toContain('The 2 images are photos of the same recipe')
		expect(photos.map((photo) => photo.image_url.url)).toEqual([
			`data:image/jpeg;base64,${Buffer.from('one').toString('base64')}`,
			`data:image/jpeg;base64,${Buffer.from('two').toString('base64')}`
		])
	})
})

describe('generateRecipeWithLLM', () => {
	const generatedRecipe = {
		name: 'Chocolate Lava Cake',
		author: null,
		ingredients: ['200g dark chocolate', '4 eggs', '100g butter'],
		instructions: ['Melt chocolate and butter.', 'Whisk in eggs.', 'Bake for 12 minutes.'],
		prepTime: 'PT15M',
		cookTime: 'PT12M',
		servings: '4'
	}

	beforeEach(() => {
		vi.stubEnv('OPENAI_API_KEY', 'test-key')
		vi.stubEnv('LLM_TEXT_MODEL', 'test-text-model')
		vi.spyOn(console, 'error').mockImplementation(() => {})
		vi.spyOn(console, 'log').mockImplementation(() => {})
		vi.mocked(ChatOpenAI).mockImplementation(function () {
			return {
				invoke: vi.fn().mockResolvedValue({ content: JSON.stringify(generatedRecipe) })
			}
		})
	})

	afterEach(() => {
		vi.unstubAllEnvs()
		vi.restoreAllMocks()
	})

	it('generates a recipe from a user prompt', async () => {
		const result = await generateRecipeWithLLM({
			prompt: 'A rich chocolate lava cake',
			provider: 'openai',
			unitsPreference: 'metric',
			language: 'eng'
		})

		expect(result.name).toBe('Chocolate Lava Cake')
		expect(result.ingredients).toHaveLength(3)
		expect(result.instructions).toHaveLength(3)
		expect(result.servings).toBe('4')
	})

	it('accepts US volumetric unit preference without error', async () => {
		const result = await generateRecipeWithLLM({
			prompt: 'Fluffy pancakes',
			provider: 'openai',
			unitsPreference: 'americanVolumetric',
			language: 'eng'
		})

		expect(result.name).toBe('Chocolate Lava Cake')
	})
})

describe('runRecipePromptWithLLM', () => {
	afterEach(() => {
		vi.unstubAllEnvs()
	})

	it('sends a long prompt whole', async () => {
		vi.stubEnv('OPENAI_API_KEY', 'test-key')
		vi.stubEnv('LLM_TEXT_MODEL', 'test-text-model')
		const invoke = vi.fn().mockResolvedValue({ content: '{"instructions":["Cook"]}' })
		vi.mocked(ChatOpenAI).mockImplementation(function () {
			return fake({ invoke })
		})
		const prompt = `${'Stir the pot. '.repeat(1000)}Return format: {}`

		const result = await runRecipePromptWithLLM({ provider: 'openai', prompt })

		expect(result).toEqual({ instructions: ['Cook'] })
		expect(invoke.mock.calls[0][0].at(-1).content).toBe(prompt)
	})
})

describe('missing model', () => {
	beforeEach(() => {
		vi.stubEnv('OPENAI_API_KEY', 'test-key')
		vi.stubEnv('LLM_TEXT_MODEL', '')
		vi.stubEnv('LLM_API_ENGINE_TEXT', '')
		vi.mocked(ChatOpenAI).mockImplementation(() => ({ invoke: vi.fn() }))
	})

	afterEach(() => {
		vi.unstubAllEnvs()
		vi.restoreAllMocks()
	})

	it('throws a helpful error instead of guessing a model', async () => {
		await expect(
			extractRecipeWithLLM({ provider: 'openai', type: 'text', content: 'Salmon cakes' })
		).rejects.toThrow(/No text model set for openai/)
		expect(ChatOpenAI).not.toHaveBeenCalled()
	})
})
