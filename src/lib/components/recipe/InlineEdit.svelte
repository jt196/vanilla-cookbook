<script>
	import { tick } from 'svelte'
	import Input from '$lib/components/ui/Form/Input.svelte'
	import Textarea from '$lib/components/ui/Form/Textarea.svelte'
	import Button from '$lib/components/ui/Button.svelte'
	import TickSymbol from '$lib/components/svg/TickSymbol.svelte'
	import X from '$lib/components/svg/X.svelte'
	import { t } from '$lib/stores/locale.js'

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

	/** Open the editor with the field's current text and focus the first box. */
	async function start() {
		draft = Object.fromEntries(fields.map((field) => [field.key, field.value ?? '']))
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
		if (saving) return
		/** @type {Record<string, string>} */
		const changed = {}
		for (const field of fields) {
			if ((draft[field.key] ?? '') !== (field.value ?? '')) changed[field.key] = draft[field.key]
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

	/**
	 * Tapping away from the editor saves it.
	 * @param {FocusEvent} event
	 */
	function handleFocusOut(event) {
		// Closing (✕, Esc) removes the box, which can fire focusout: that mustn't save
		if (!active) return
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
				disabled={saving}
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
						disabled={saving}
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
			{/each}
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
