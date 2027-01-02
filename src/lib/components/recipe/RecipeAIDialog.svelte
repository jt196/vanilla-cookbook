<script>
	import Dialog from '$lib/components/ui/Dialog.svelte'
	import Button from '$lib/components/ui/Button.svelte'
	import Textarea from '$lib/components/ui/Form/Textarea.svelte'
	import InfoText from '$lib/components/ui/InfoText.svelte'
	import FeedbackMessage from '$lib/components/ui/FeedbackMessage.svelte'
	import { t, langStore } from '$lib/stores/locale.js'
	import { langToBcp47 } from '$lib/i18n/index.js'
	import { requestRecipeEdit } from '$lib/utils/crud.js'
	import { durationToText } from '$lib/utils/parse/parseHelpers'
	import { AI_EDIT_FIELDS, diffLines, MAX_INSTRUCTION, pickRecipeText } from '$lib/utils/recipeEdit'
	import { isIsoDuration } from '$lib/utils/recipeTime'

	/** @typedef {import('$lib/utils/recipeEdit').RecipeText} RecipeText */

	/**
	 * Asks the AI to change a recipe, shows what would change, and saves it only when told to.
	 * `onUpdate` and `onSaveAsNew` get the changed fields and return whether saving worked.
	 *
	 * @type {{ isOpen?: boolean, recipe: any, onUpdate: (changes: RecipeText) => Promise<boolean>, onSaveAsNew: (changes: RecipeText) => Promise<boolean> }}
	 */
	let { isOpen = $bindable(false), recipe, onUpdate, onSaveAsNew } = $props()

	const LABELS = {
		name: 'recipeForm.name',
		description: 'recipeForm.description',
		servings: 'recipeForm.servings',
		prep_time: 'recipeForm.prepTime',
		cook_time: 'recipeForm.cookTime',
		total_time: 'recipeForm.totalTime',
		ingredients: 'recipeForm.ingredients',
		equipment: 'recipeForm.equipment',
		directions: 'recipeForm.directions',
		notes: 'recipeForm.notes',
		nutritional_info: 'recipeForm.nutritionalInfo'
	}

	let instruction = $state('')
	let summary = $state('')
	/** All changes so far, compared with the saved recipe @type {RecipeText} */
	let changes = $state({})
	let asking = $state(false)
	let saving = $state(/** @type {'update' | 'new' | null} */ (null))
	let error = $state({ message: '', code: /** @type {string | null} */ (null) })

	// Answers to a question asked before the dialog was closed or restarted are dropped
	let session = 0

	const busy = $derived(asking || !!saving)
	const changedFields = $derived(AI_EDIT_FIELDS.filter((field) => field in changes))

	function reset() {
		session++
		instruction = ''
		summary = ''
		changes = {}
		asking = false
		error = { message: '', code: null }
	}

	/**
	 * A field's text for display: stored times are ISO 8601, so show those as words.
	 * @param {string | null | undefined} text
	 */
	function display(text) {
		return isIsoDuration(text) ? durationToText(text.trim(), langToBcp47($langStore)) : text
	}

	async function ask() {
		if (busy || !instruction.trim()) return
		const current = session
		asking = true
		error = { message: '', code: null }
		const draft = { ...recipe, ...changes }
		const result = await requestRecipeEdit(pickRecipeText(draft), instruction)
		if (current !== session) return
		asking = false
		if (!result.success) {
			error = {
				message: result.error || '',
				code: result.code || (result.error ? null : 'recipeAi.msg.failed')
			}
			return
		}
		// A follow-up can put a field back as it was, which is then no longer a change
		const merged = { ...changes, ...result.data.changes }
		changes = Object.fromEntries(
			Object.entries(merged).filter(([field, text]) => text !== (recipe[field] ?? '').trim())
		)
		summary = result.data.summary
		instruction = ''
	}

	/** @param {'update' | 'new'} mode */
	async function save(mode) {
		if (busy) return
		saving = mode
		error = { message: '', code: null }
		const saved = await (mode === 'new' ? onSaveAsNew : onUpdate)($state.snapshot(changes))
		saving = null
		if (saved) {
			isOpen = false
		} else {
			error = {
				message: '',
				code: mode === 'new' ? 'recipe.msg.createFail' : 'recipe.msg.updateFail'
			}
		}
	}

	/**
	 * ⌘/Ctrl+Enter sends the instruction.
	 * @param {KeyboardEvent} event
	 */
	function handleKeydown(event) {
		if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault()
			ask()
		}
	}
</script>

<Dialog bind:isOpen onClose={reset} closeOnBackdrop={!busy && !summary} class="max-w-2xl">
	<h3 class="font-bold text-lg mb-2">{$t('recipeAi.title')}</h3>

	{#if summary}
		<p class="my-3" aria-live="polite">{summary}</p>
		{#if !changedFields.length}
			<InfoText>{$t('recipeAi.noChanges')}</InfoText>
		{/if}
		{#each changedFields as field (field)}
			<section class="my-3">
				<h4 class="font-semibold mb-1">{$t(LABELS[field])}</h4>
				<ul class="rounded-box border border-base-300 p-2 text-sm">
					{#each diffLines(display(recipe[field]), display(changes[field])) as line, i (i)}
						<li
							class={{
								'px-2 py-0.5 rounded': true,
								'truncate text-base-content/60': line.type === 'same',
								'bg-error/15 line-through': line.type === 'removed',
								'bg-success/20': line.type === 'added'
							}}>
							{#if line.type !== 'same'}
								<span class="sr-only"
									>{$t(
										line.type === 'added' ? 'recipeAi.addedLine' : 'recipeAi.removedLine'
									)}</span>
							{/if}
							{line.text}
						</li>
					{/each}
				</ul>
			</section>
		{/each}
	{/if}

	<Textarea
		id="recipe-ai-instruction"
		rows={summary ? 2 : 3}
		aria-label={$t(summary ? 'recipeAi.refine' : 'recipeAi.title')}
		placeholder={$t(summary ? 'recipeAi.refine' : 'recipeAi.placeholder')}
		maxlength={MAX_INSTRUCTION}
		disabled={busy}
		onkeydown={handleKeydown}
		bind:value={instruction} />
	{#if !summary}
		<InfoText class="mt-1">{$t('recipeAi.hint')}</InfoText>
	{/if}

	<FeedbackMessage message={error.message} messageCode={error.code} type="error" inline={true} />

	<div class="modal-action flex-wrap">
		{#if summary}
			<Button size="sm" style="ghost" color="secondary" disabled={busy} onclick={reset}>
				{$t('recipeAi.startOver')}
			</Button>
		{/if}
		<Button
			size="sm"
			style="outline"
			color="secondary"
			disabled={!!saving}
			onclick={() => (isOpen = false)}>
			{$t('common.cancel')}
		</Button>
		<Button
			size="sm"
			style={changedFields.length ? 'soft' : 'standard'}
			loading={asking}
			disabled={busy || !instruction.trim()}
			onclick={ask}>
			{$t(asking ? 'recipeAi.thinking' : 'recipeAi.send')}
		</Button>
		{#if changedFields.length}
			<Button
				size="sm"
				style="outline"
				loading={saving === 'new'}
				disabled={busy}
				onclick={() => save('new')}>
				{$t('recipeAi.saveAsNew')}
			</Button>
			<Button
				size="sm"
				loading={saving === 'update'}
				disabled={busy}
				onclick={() => save('update')}>
				{$t('recipeAi.update')}
			</Button>
		{/if}
	</div>
</Dialog>
