import { expect, it, describe, beforeEach, vi } from 'vitest'
// NOTE: jest-dom adds handy assertions to Jest and it is recommended, but not required.
import '@testing-library/jest-dom/vitest'
import { sortState, searchFields } from '$lib/stores/recipeFilter'
import { get } from 'svelte/store'

import { render, fireEvent, screen } from '@testing-library/svelte/svelte5'

import Scale from '$lib/components/ui/Scale.svelte'
import RecipeScopeTabs from '$lib/components/recipe/RecipeScopeTabs.svelte'
import Button from '$lib/components/ui/Button.svelte'
import { createRawSnippet, tick } from 'svelte'
import RecipeFilter from '$lib/components/recipe/RecipeFilter.svelte'
import RecipeList from '$lib/components/recipe/RecipeList.svelte'
import RecipeViewIngs from '$lib/components/recipe/RecipeViewIngs.svelte'

import { fake } from './helpers/fake.js'
describe('Scale component', () => {
	it('should increase the scale value correctly', async () => {
		const mockChange = vi.fn()
		const { rerender } = render(Scale, { props: { scale: 1, onScaleChange: mockChange } })

		const plusOneButton = screen.getByText('+1')
		const plusFiveButton = screen.getByText('+5')

		// Increase from 1 to 2 (small step)
		await fireEvent.click(plusOneButton)
		expect(mockChange).toHaveBeenLastCalledWith(2)

		await rerender({ scale: 4 })

		// Increase from 4 to 9 (big step)
		await fireEvent.click(plusFiveButton)
		expect(mockChange).toHaveBeenLastCalledWith(9)

		await rerender({ scale: 5 })

		// Increase from 5 to 6
		await fireEvent.click(plusOneButton)
		expect(mockChange).toHaveBeenLastCalledWith(6)
	})

	it('should decrease the scale value correctly', async () => {
		const mockChange = vi.fn()
		const { rerender } = render(Scale, { props: { scale: 3, onScaleChange: mockChange } })

		const minusOneButton = screen.getByText('-1')
		const minusFiveButton = screen.getByText('-5')

		// Decrease from 3 to 2
		await fireEvent.click(minusOneButton)
		expect(mockChange).toHaveBeenLastCalledWith(2)

		await rerender({ scale: 6 })

		// Decrease from 6 to 1 (big step)
		await fireEvent.click(minusFiveButton)
		expect(mockChange).toHaveBeenLastCalledWith(1)

		await rerender({ scale: 1 })

		// Clamp at minimum (0.1) when decreasing below it
		await fireEvent.click(minusOneButton)
		expect(mockChange).toHaveBeenLastCalledWith(0.1)
	})

	it('should display servings when baseServings is provided', async () => {
		const mockChange = vi.fn()
		render(Scale, { props: { scale: 1, baseServings: 4, onScaleChange: mockChange } })

		// Input should display 4 servings (scale 1 × baseServings 4)
		const input = /** @type {HTMLInputElement} */ (screen.getByRole('spinbutton'))
		expect(input.value).toBe('4')

		// +1 should add 1 serving: 5/4 = 1.25 multiplier
		await fireEvent.click(screen.getByText('+1'))
		expect(mockChange).toHaveBeenLastCalledWith(1.25)
	})
})

describe('RecipeFilter component', () => {
	const mockSortState = { key: 'created', direction: 'desc' }

	beforeEach(() => {
		// Reset stores to default values before each test
		sortState.set({ key: null, direction: null })
		searchFields.set([])
	})

	it('renders without crashing', () => {
		const { getByPlaceholderText } = render(RecipeFilter)
		expect(getByPlaceholderText('Search recipes by...')).toBeInTheDocument()
	})

	it('binds search input correctly', async () => {
		const { getByPlaceholderText } = render(RecipeFilter)
		const input = /** @type {HTMLInputElement} */ (getByPlaceholderText('Search recipes by...'))

		await fireEvent.input(input, { target: { value: 'test' } })
		expect(input.value).toBe('test')
	})

	it('toggles cumulative search fields correctly', async () => {
		const { getByLabelText } = render(RecipeFilter)
		await fireEvent.click(getByLabelText('Search fields'))

		const nameCheckbox = getByLabelText('Name')
		const ingredientsCheckbox = getByLabelText('Ingredients')

		await fireEvent.click(nameCheckbox)
		expect(get(searchFields)).toEqual(['name'])

		await fireEvent.click(ingredientsCheckbox)
		expect(get(searchFields)).toEqual(['name', 'ingredients'])

		await fireEvent.click(nameCheckbox)
		expect(get(searchFields)).toEqual(['ingredients'])
	})

	it('highlights the sort button for the active sort', async () => {
		const { getByText } = render(RecipeFilter)
		const added = getByText('Added').closest('button')
		expect(added).toHaveClass('btn-ghost')

		sortState.set(mockSortState)
		await tick()
		expect(added).not.toHaveClass('btn-ghost')
	})

	it('updates sort state correctly on date button click', async () => {
		// Render your component
		const { getByText } = render(RecipeFilter)

		// Find the button by its text
		const dateButton = getByText('Added')

		// Click the 'Added' button
		await fireEvent.click(dateButton)

		// Get the current value of the sortState store
		const updatedSortState = get(sortState)

		// Check if the sortState store has been updated correctly
		expect(updatedSortState).toEqual({ key: 'created', direction: 'desc' })
	})

	it('updates sort state correctly on title button click', async () => {
		// Render your component
		const { getByText } = render(RecipeFilter)

		// Find the button by its text
		const titleButton = getByText('Title')

		// Click the 'Title' button
		await fireEvent.click(titleButton)

		// Get the current value of the sortState store
		const updatedSortState = get(sortState)

		// Check if the sortState store has been updated correctly
		expect(updatedSortState).toEqual({ key: 'name', direction: 'desc' })
	})
})

describe('RecipeList component', () => {
	const mockRecipes = [
		{
			name: 'Recipe A',
			created: new Date('2022-01-01'),
			image_url: 'http://example.com/imageA.jpg',
			userId: 1,
			uid: 'A',
			photos: [
				{
					id: '!test',
					fileType: 'jpg'
				}
			]
		},
		{ name: 'Recipe B', created: new Date('2022-01-02'), userId: 2, uid: 'B' }
	]

	it('renders without crashing', () => {
		const { container } = render(RecipeList, {
			useVirtualList: false,
			filteredRecipes: mockRecipes,
			viewMode: 'owner',
			viewerUserId: fake(1)
		})
		expect(container).toBeInTheDocument()
	})

	it('renders the correct number of recipes', () => {
		const { container } = render(RecipeList, {
			useVirtualList: false,
			filteredRecipes: mockRecipes,
			viewMode: 'owner',
			viewerUserId: fake(1)
		})

		// Each recipe card renders as a link to its detail page
		const recipeLinks = [...container.querySelectorAll('a')].filter((link) =>
			link.getAttribute('href')?.startsWith('/recipe/')
		)
		expect(recipeLinks.length).toBe(mockRecipes.length)
	})

	it('displays an image if the recipe has a valid image_url', () => {})

	it('displays an image if the recipe has a valid image_url', () => {
		const { getByAltText } = render(RecipeList, {
			useVirtualList: false,
			filteredRecipes: mockRecipes,
			viewMode: 'owner',
			viewerUserId: fake(1)
		})

		const image = getByAltText('Recipe A thumbnail')
		expect(image).toBeInTheDocument()

		// Assuming that the id of the photo for "Recipe A" is known and is stored in a variable called photoId
		const photoId = mockRecipes[0].photos[0].id // or however you get the id from the mock
		expect(/** @type {HTMLImageElement} */ (image).src).toContain(`/api/recipe/image/${photoId}`)
	})
})

describe('RecipeScopeTabs component', () => {
	it('links to the viewer’s recipes and all recipes, marking the current one', () => {
		render(RecipeScopeTabs, { props: { userId: 'u1', active: 'all' } })
		const mine = screen.getByRole('link', { name: 'My Recipes' })
		const all = screen.getByRole('link', { name: 'All Recipes' })

		expect(mine).toHaveAttribute('href', '/user/u1/recipes')
		expect(mine).not.toHaveAttribute('aria-current')
		expect(all).toHaveAttribute('href', '/recipes')
		expect(all).toHaveAttribute('aria-current', 'page')
		expect(all).toHaveClass('tab-active')
	})
})

describe('Button component', () => {
	const label = createRawSnippet(() => ({ render: () => '<span>Log in</span>' }))

	it('keeps its own size and shows a spinner inside while loading', () => {
		render(Button, { props: { loading: true, disabled: true, class: 'w-full', children: label } })
		const button = screen.getByRole('button', { name: 'Log in' })

		// `loading` on the button itself would turn the whole button into a spinner mask
		expect(button).not.toHaveClass('loading')
		expect(button).toHaveClass('btn', 'btn-primary', 'w-full')
		expect(button).toHaveAttribute('aria-busy', 'true')
		expect(button.querySelector('.loading.loading-spinner')).not.toBeNull()
	})

	it('renders no spinner when not loading', () => {
		render(Button, { props: { children: label } })
		expect(screen.getByRole('button', { name: 'Log in' }).querySelector('.loading')).toBeNull()
	})
})

describe('RecipeViewIngs button rows', () => {
	const garlic = {
		ingredient: 'garlic',
		quantity: 1,
		unit: 'clove',
		additional: 'finely chopped',
		originalString: '1 clove garlic, finely chopped'
	}

	/** @param {Record<string, unknown>} userSettings */
	const renderIngs = (userSettings) =>
		render(RecipeViewIngs, {
			props: {
				ingredients: [garlic],
				sanitizedIngredients: [garlic],
				scale: 1,
				selectedSystem: 'metric',
				measurementSystem: { system: 'metric' },
				recipeUid: 'r1',
				user: { ingExtra: false, ingMatch: false, ingOriginal: false, ...userSettings },
				onScaleChange: vi.fn(),
				onSelectedSystemChange: vi.fn()
			}
		})

	const extraToggle = () => screen.queryByRole('button', { name: 'Show or hide extra text' })

	it('hides the unit switch and shows the extra toggle with the default settings', () => {
		renderIngs({ showUnitButtons: false, showDisplayToggles: true })
		expect(screen.queryByText('Metric')).not.toBeInTheDocument()
		expect(extraToggle()).toBeInTheDocument()
	})

	it('shows the unit switch and hides the extra toggle when set the other way', () => {
		renderIngs({ showUnitButtons: true, showDisplayToggles: false })
		expect(screen.getByText('Metric')).toBeInTheDocument()
		expect(extraToggle()).not.toBeInTheDocument()
		expect(screen.queryByText(/finely chopped/)).not.toBeInTheDocument()
	})

	it('shows both when the settings are missing, as for logged-out visitors', () => {
		renderIngs({})
		expect(screen.getByText('Metric')).toBeInTheDocument()
		expect(extraToggle()).toBeInTheDocument()
	})

	it('expands and collapses the extra text on the line itself', async () => {
		renderIngs({})
		const toggle = /** @type {HTMLElement} */ (extraToggle())
		expect(toggle).toHaveAttribute('aria-expanded', 'false')
		expect(screen.queryByText('finely chopped')).not.toBeInTheDocument()

		await fireEvent.click(toggle)
		expect(toggle).toHaveAttribute('aria-expanded', 'true')
		expect(screen.getByText('finely chopped')).toBeInTheDocument()
		// Toggling doesn't strike the ingredient through
		expect(document.querySelector('.struck')).toBeNull()

		await fireEvent.click(toggle)
		expect(screen.queryByText('finely chopped')).not.toBeInTheDocument()
	})

	it('starts expanded when Display Extra is on', () => {
		renderIngs({ ingExtra: true })
		expect(extraToggle()).toHaveAttribute('aria-expanded', 'true')
		expect(screen.getByText('finely chopped')).toBeInTheDocument()
	})
})
