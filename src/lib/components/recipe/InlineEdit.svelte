<script>
	import { tick } from 'svelte'
	import Input from '$lib/components/ui/Form/Input.svelte'
	import Textarea from '$lib/components/ui/Form/Textarea.svelte'
	import Button from '$lib/components/ui/Button.svelte'
	import FeedbackMessage from '$lib/components/ui/FeedbackMessage.svelte'
	import Bolt from '$lib/components/svg/Bolt.svelte'
	import Undo from '$lib/components/svg/Undo.svelte'
	import TickSymbol from '$lib/components/svg/TickSymbol.svelte'
	import X from '$lib/components/svg/X.svelte'
	import { t } from '$lib/stores/locale.js'

	/**
	 * An AI action on a field's text, e.g. Clean Ingredients. `run` gets the text in the box and
	 * returns its replacement, or a message to show when it fails.
	 * @typedef {Object} InlineEditAI
	 * @property {string} label
	 * @property {string} busyLabel - Shown while it runs
	 * @property {(text: string) => Promise<{ text?: string, error?: string, code?: string | null }>} run
	 * @property {boolean} [allowEmpty] - Can run on an empty box
	 * @property {string} [originalKey] - Recipe column that keeps the text from before the AI
	 *   changed it; leave it out when the recipe already has an original
	 */

	/**
	 * One editable recipe field: the database column, its label and current text.
	 * @typedef {Object} InlineEditField
	 * @property {string} key - Recipe column, e.g. `ingredients`
	 * @property {string} label - Shown above the box
	 * @property {string | null | undefined} value - Text to start editing from
	 * @property {boolean} [multiline] - A textarea rather than a one-line input
	 * @property {number} [rows] - Textarea height
	 * @property {string} [placeholder]
	 * @property {boolean} [markdown] - List continuation and ⌘B / ⌘I in the textarea
	 * @property {InlineEditAI | null} [ai] - AI action offered under the box
	 */

	/** @type {{editing: boolean, fields: InlineEditField[], empty?: boolean, addLabel?: string, onSave: (values: Record<string, string>) => Promise<boolean>, class?: string, children?: import('svelte').Snippet}} */
	let {
		editing,
		fields,
		empty = false,
		addLabel = '',
		onSave,
		class: className = '',
		children
	} = $props()

	let active = $state(false)
	let saving = $state(false)
	/** @type {Record<string, string>} */
	let draft = $state({})
	/** @type {HTMLDivElement | null} */
	let container = $state(null)

	/** Key of the field the AI is working on */
	let aiRunning = $state(/** @type {string | null} */ (null))
	/** Each field's text from before the AI changed it, for undo @type {Record<string, string>} */
	let beforeAI = $state({})
	let aiError = $state({ message: '', code: /** @type {string | null} */ (null) })

	/** Open the editor with the field's current text and focus the first box. */
	async function start() {
		draft = Object.fromEntries(fields.map((field) => [field.key, field.value ?? '']))
		beforeAI = {}
		aiError = { message: '', code: null }
		active = true
		await tick()
		const box = container?.querySelector('input, textarea')
		if (box instanceof HTMLElement) box.focus()
	}

	function cancel() {
		active = false
	}

	/** Save the fields that changed, then close. Stays open when the save fails. */
	async function save() {
		if (saving || aiRunning) return
		/** @type {Record<string, string>} */
		const changed = {}
		for (const field of fields) {
			if ((draft[field.key] ?? '') !== (field.value ?? '')) changed[field.key] = draft[field.key]
			// Keep the text from before the AI changed it, as the full editor does
			const originalKey = field.ai?.originalKey
			if (originalKey && field.key in changed && beforeAI[field.key]?.trim()) {
				changed[originalKey] = beforeAI[field.key]
			}
		}
		if (!Object.keys(changed).length) {
			active = false
			return
		}
		saving = true
		const ok = await onSave(changed)
		saving = false
		if (ok) active = false
	}

	/** @param {string} key */
	async function focusField(key) {
		await tick()
		const box = container?.querySelector(`#inline-${key}`)
		if (box instanceof HTMLElement) box.focus()
	}

	/**
	 * Run a field's AI action and put the result in its box, unsaved.
	 * @param {InlineEditField} field
	 */
	async function runAI(field) {
		if (!field.ai || aiRunning) return
		const before = draft[field.key]
		const session = draft
		aiRunning = field.key
		aiError = { message: '', code: null }
		const result = await field.ai.run(before)
		aiRunning = null
		// Cancelled while it ran
		if (!active || session !== draft) return
		if (result.text) {
			draft[field.key] = result.text
			beforeAI[field.key] = before
		} else {
			aiError = { message: result.error || '', code: result.code || null }
		}
		focusField(field.key)
	}

	/** @param {string} key */
	function undoAI(key) {
		draft[key] = beforeAI[key]
		delete beforeAI[key]
		focusField(key)
	}

	/**
	 * Tapping away from the editor saves it.
	 * @param {FocusEvent} event
	 */
	function handleFocusOut(event) {
		// Closing (✕, Esc) removes the box, which can fire focusout: that mustn't save
		if (!active || aiRunning) return
		const next = /** @type {Node | null} */ (event.relatedTarget)
		if (next && container?.contains(next)) return
		save()
	}

	/**
	 * Esc cancels; Enter in a one-line box, or ⌘/Ctrl+Enter anywhere, saves.
	 * @param {KeyboardEvent} event
	 */
	function handleKeydown(event) {
		if (event.key === 'Escape') {
			event.preventDefault()
			cancel()
		} else if (
			event.key === 'Enter' &&
			(event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement)
		) {
			event.preventDefault()
			save()
		}
	}

	/**
	 * Open the editor from the keyboard.
	 * @param {KeyboardEvent} event
	 */
	function handleBlockKeydown(event) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault()
			start()
		}
	}

	// Leaving edit mode closes any open editor without saving
	$effect(() => {
		if (!editing) active = false
	})
</script>

{#if active}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		bind:this={container}
		class="rounded-box border border-primary bg-base-100 p-3 my-2 {className}"
		onfocusout={handleFocusOut}
		onkeydown={handleKeydown}>
		<!-- mousedown preventDefault keeps focus in the box, so ✕ doesn't save on the way out -->
		<div class="sticky top-0 z-10 flex justify-end gap-2 bg-base-100 pb-1">
			<Button
				size="sm"
				style="ghost"
				color="secondary"
				aria-label={$t('common.cancel')}
				disabled={saving}
				onmousedown={(event) => event.preventDefault()}
				onclick={cancel}>
				<X width="16px" height="16px" />
			</Button>
			<Button
				size="sm"
				aria-label={$t('common.save')}
				loading={saving}
				disabled={saving || !!aiRunning}
				onmousedown={(event) => event.preventDefault()}
				onclick={save}>
				<TickSymbol width="16px" height="16px" />
			</Button>
		</div>
		<div class="flex flex-col gap-2">
			{#each fields as field (field.key)}
				{#if field.multiline}
					<Textarea
						id="inline-{field.key}"
						label={field.label}
						rows={field.rows ?? 6}
						placeholder={field.placeholder ?? ''}
						markdown={field.markdown ?? false}
						disabled={saving || !!aiRunning}
						bind:value={draft[field.key]} />
				{:else}
					<Input
						type="text"
						id="inline-{field.key}"
						label={field.label}
						placeholder={field.placeholder ?? ''}
						disabled={saving}
						bind:value={draft[field.key]} />
				{/if}
				{#if field.ai}
					<div class="flex flex-wrap gap-2">
						<Button
							size="sm"
							style="soft"
							disabled={saving ||
								!!aiRunning ||
								(!field.ai.allowEmpty && !draft[field.key]?.trim())}
							loading={aiRunning === field.key}
							onmousedown={(event) => event.preventDefault()}
							onclick={() => runAI(field)}>
							{#if aiRunning === field.key}
								{field.ai.busyLabel}
							{:else}
								<Bolt width="16px" height="16px" />
								{field.ai.label}
							{/if}
						</Button>
						{#if field.key in beforeAI}
							<Button
								size="sm"
								style="outline"
								color="secondary"
								disabled={saving || !!aiRunning}
								onmousedown={(event) => event.preventDefault()}
								onclick={() => undoAI(field.key)}>
								<Undo width="16px" height="16px" />
								{$t('common.undo')}
							</Button>
						{/if}
					</div>
				{/if}
			{/each}
			<FeedbackMessage
				message={aiError.message}
				messageCode={aiError.code}
				type="error"
				inline={true} />
		</div>
	</div>
{:else if editing}
	<div
		role="button"
		tabindex="0"
		aria-label={empty ? addLabel : `${$t('common.edit')}: ${fields.map((f) => f.label).join(', ')}`}
		class="inline-edit-target rounded-box cursor-text {className}"
		onclick={start}
		onkeydown={handleBlockKeydown}>
		{#if empty}
			<p class="px-3 py-2 text-sm italic text-base-content/60">+ {addLabel}</p>
		{:else}
			<!-- inert: in edit mode a tap edits the block instead of ticking ingredients etc. -->
			<div inert>
				{@render children?.()}
			</div>
		{/if}
	</div>
{:else}
	{@render children?.()}
{/if}

<style>
	.inline-edit-target {
		outline: 1px dashed color-mix(in oklab, var(--color-base-content) 30%, transparent);
		outline-offset: 4px;
		margin: 0.5rem 0;
	}
	.inline-edit-target:hover,
	.inline-edit-target:focus-visible {
		outline-color: var(--color-primary);
		outline-style: solid;
	}
</style>
