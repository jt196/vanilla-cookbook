import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, fireEvent, screen, waitFor } from '@testing-library/svelte/svelte5'

vi.mock('$lib/utils/crud.js', () => ({ requestRecipeEdit: vi.fn() }))

import { requestRecipeEdit } from '$lib/utils/crud.js'
import InlineEdit from '$lib/components/recipe/InlineEdit.svelte'
import RecipeAIDialog from '$lib/components/recipe/RecipeAIDialog.svelte'
import { fake } from './helpers/fake.js'

// jsdom has no dialog methods
HTMLDialogElement.prototype.showModal = function () {
	this.open = true
}
HTMLDialogElement.prototype.close = function () {
	this.open = false
}

// Nor animations, which the error message's transition uses
Element.prototype.animate = () => fake({ cancel() {}, finished: Promise.resolve() })

const recipe = { uid: 'r1', name: 'Pancakes', ingredients: '2 eggs\n200ml milk' }

describe('RecipeAIDialog', () => {
	beforeEach(() => {
		vi.clearAllMocks()
	})

	/** @param {string} text */
	async function ask(text) {
		await fireEvent.input(screen.getByRole('textbox'), { target: { value: text } })
		await fireEvent.click(screen.getByText('Ask'))
	}

	it('builds follow-ups on the unsaved changes and saves them all together', async () => {
		const onUpdate = vi.fn().mockResolvedValue(true)
		render(RecipeAIDialog, { isOpen: true, recipe, onUpdate, onSaveAsNew: vi.fn() })

		vi.mocked(requestRecipeEdit).mockResolvedValueOnce({
			success: true,
			data: {
				changes: { name: 'Vegan pancakes', ingredients: '1 banana\n200ml oat milk' },
				summary: 'Now vegan.'
			}
		})
		await ask('Make it vegan')
		await screen.findByText('Now vegan.')
		expect(onUpdate).not.toHaveBeenCalled()

		// Putting the name back means it's no longer a change
		vi.mocked(requestRecipeEdit).mockResolvedValueOnce({
			success: true,
			data: { changes: { name: 'Pancakes' }, summary: 'Name restored.' }
		})
		await ask('Keep the old name')
		await screen.findByText('Name restored.')
		expect(vi.mocked(requestRecipeEdit).mock.calls[1][0]).toEqual({
			name: 'Vegan pancakes',
			ingredients: '1 banana\n200ml oat milk'
		})

		await fireEvent.click(screen.getByText('Update recipe'))
		await waitFor(() =>
			expect(onUpdate).toHaveBeenCalledWith({ ingredients: '1 banana\n200ml oat milk' })
		)
	})

	it('shows the error and keeps the instruction when the AI fails', async () => {
		vi.mocked(requestRecipeEdit).mockResolvedValue({ success: false, error: 'No credit left' })
		render(RecipeAIDialog, { isOpen: true, recipe, onUpdate: vi.fn(), onSaveAsNew: vi.fn() })
		await ask('Make it vegan')
		await screen.findByText('No credit left')
		expect(screen.getByRole('textbox')).toHaveValue('Make it vegan')
		expect(screen.queryByText('Update recipe')).not.toBeInTheDocument()
	})
})

describe('InlineEdit AI action', () => {
	/** @param {(text: string) => Promise<any>} run */
	async function open(run) {
		const onSave = vi.fn().mockResolvedValue(true)
		render(InlineEdit, {
			editing: true,
			onSave,
			fields: [
				{
					key: 'directions',
					label: 'Directions',
					value: 'Long text',
					multiline: true,
					ai: { label: 'Summarize', busyLabel: '...', originalKey: 'directions_original', run }
				}
			]
		})
		await fireEvent.click(screen.getByRole('button'))
		await fireEvent.click(screen.getByText('Summarize'))
		return onSave
	}

	it('fills the box without saving, then saves the text with its original', async () => {
		const onSave = await open(async () => ({ text: 'Short' }))
		await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('Short'))
		expect(onSave).not.toHaveBeenCalled()

		await fireEvent.click(screen.getByLabelText('Save'))
		expect(onSave).toHaveBeenCalledWith({ directions: 'Short', directions_original: 'Long text' })
	})

	it('undoes the change', async () => {
		const onSave = await open(async () => ({ text: 'Short' }))
		await fireEvent.click(await screen.findByText('Undo'))
		expect(screen.getByRole('textbox')).toHaveValue('Long text')
		await fireEvent.click(screen.getByLabelText('Save'))
		expect(onSave).not.toHaveBeenCalled()
	})

	it('shows the error and leaves the text alone when it fails', async () => {
		await open(async () => ({ error: 'No credit left' }))
		await screen.findByText('No credit left')
		expect(screen.getByRole('textbox')).toHaveValue('Long text')
	})
})
