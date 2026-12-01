<script>
	import { untrack } from 'svelte'
	import Dialog from '$lib/components/ui/Dialog.svelte'
	import Button from '$lib/components/ui/Button.svelte'
	import Badge from '$lib/components/ui/Badge.svelte'
	import FeedbackMessage from '$lib/components/ui/FeedbackMessage.svelte'
	import DensityPicker from '$lib/components/recipe/DensityPicker.svelte'
	import {
		deleteIngredientMatch,
		saveIngredientMatches,
		searchIngredientDensities
	} from '$lib/utils/crud'
	import { t } from '$lib/stores/locale.js'

	/**
	 * @typedef {{ name: string, gramsPerCup: number, custom?: boolean }} Density
	 * @typedef {{
	 *   text: string,
	 *   current: Density | null,
	 *   confidence: string,
	 *   mine: boolean,
	 *   choice: Density | null,
	 *   include: boolean,
	 *   searching: boolean,
	 *   settingDensity: boolean,
	 *   searched: boolean,
	 *   query: string,
	 *   results: Density[]
	 * }} MatchRow
	 */

	/** @type {{ isOpen: boolean, ingredients: any[], focusText?: string | null, onSaved?: () => void }} */
	let { isOpen = $bindable(), ingredients, focusText = null, onSaved } = $props()

	let rows = $state(/** @type {MatchRow[]} */ ([]))
	let saving = $state(false)
	let feedbackCode = $state(/** @type {string|null} */ (null))

	const confidenceColor = /** @type {Record<string, 'primary'|'success'|'warning'|'error'>} */ ({
		confirmed: 'primary',
		exact: 'success',
		likely: 'warning',
		guess: 'error',
		none: 'error'
	})

	/**
	 * One row per distinct ingredient name that went through density matching. With
	 * `focusText`, only that ingredient's row.
	 *
	 * @param {any[]} list
	 * @param {string|null} focus
	 * @returns {MatchRow[]}
	 */
	function buildRows(list, focus) {
		/** @type {Record<string, MatchRow>} */
		const byText = {}
		for (const ing of list) {
			if (!ing?.matchText || !ing?.matchConfidence || byText[ing.matchText]) continue
			if (focus && ing.matchText !== focus) continue
			const current =
				ing.matchConfidence === 'none' || !ing.dryIngredient
					? null
					: {
							name: ing.dryIngredient.name,
							gramsPerCup: ing.dryIngredient.gramsPerCup,
							custom: !!ing.dryIngredient.custom
						}
			byText[ing.matchText] = {
				text: ing.matchText,
				current,
				confidence: ing.matchConfidence,
				mine: !!ing.matchMine,
				choice: current,
				include: !!current && ing.matchConfidence !== 'confirmed',
				searching: !current || !!focus,
				// Nothing known: go straight to setting a density, alongside the search
				settingDensity: !current || !!current.custom,
				searched: false,
				query: ing.matchText,
				results: []
			}
		}
		return Object.values(byText)
	}

	// Rebuild the rows each time the dialog opens
	$effect(() => {
		if (!isOpen) return
		const built = buildRows(ingredients, focusText)
		untrack(() => {
			rows = built
			feedbackCode = null
			for (const row of rows) if (row.searching) runSearch(row)
		})
	})

	const toSave = $derived(rows.filter((row) => row.include && row.choice))

	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let searchTimer

	/** @param {MatchRow} row */
	async function runSearch(row) {
		const response = await searchIngredientDensities(row.query)
		row.results = response.success ? (response.data?.results ?? []) : []
		row.searched = true
	}

	/**
	 * Whether two densities are the same choice.
	 *
	 * @param {Density | null} a
	 * @param {Density | null} b
	 * @returns {boolean}
	 */
	const sameChoice = (a, b) =>
		a?.name === b?.name && !!a?.custom === !!b?.custom && a?.gramsPerCup === b?.gramsPerCup

	/**
	 * @param {MatchRow} row
	 * @param {number} gramsPerCup
	 */
	function setCustom(row, gramsPerCup) {
		row.choice = { name: row.text, gramsPerCup, custom: true }
		row.include = true
	}

	/** @param {MatchRow} row */
	function onQueryInput(row) {
		clearTimeout(searchTimer)
		searchTimer = setTimeout(() => runSearch(row), 250)
	}

	/** @param {MatchRow} row */
	function startSearch(row) {
		row.searching = true
		if (!row.results.length) runSearch(row)
	}

	/**
	 * @param {MatchRow} row
	 * @param {Density} density
	 */
	function choose(row, density) {
		row.choice = density
		row.include = true
		row.searching = false
	}

	/** @param {MatchRow} row */
	async function forget(row) {
		saving = true
		const response = await deleteIngredientMatch(row.text)
		saving = false
		if (response.success) {
			isOpen = false
			onSaved?.()
		} else {
			feedbackCode = 'ingredientMatch.saveFail'
		}
	}

	async function save() {
		if (!toSave.length) return
		saving = true
		const response = await saveIngredientMatches(
			toSave.map((row) =>
				row.choice?.custom
					? { text: row.text, gramsPerCup: row.choice.gramsPerCup }
					: { text: row.text, ingredientName: row.choice?.name ?? '' }
			)
		)
		saving = false
		if (response.success) {
			isOpen = false
			onSaved?.()
		} else {
			feedbackCode = 'ingredientMatch.saveFail'
		}
	}
</script>

{#if isOpen}
	<Dialog bind:isOpen class="max-w-2xl">
		<h3 class="font-bold text-lg">{$t('ingredientMatch.title')}</h3>
		<p class="text-sm opacity-70 mb-3">{$t('ingredientMatch.hint')}</p>
		{#if rows.length === 0}
			<p class="text-sm">{$t('ingredientMatch.empty')}</p>
		{/if}
		<ul class="space-y-3 max-h-[60vh] overflow-y-auto">
			{#each rows as row (row.text)}
				<li class="border border-base-300 rounded-box p-2">
					<div class="flex items-start gap-2">
						<input
							type="checkbox"
							class="checkbox checkbox-primary checkbox-sm mt-1"
							aria-label={$t('ingredientMatch.include', { name: row.text })}
							disabled={!row.choice}
							bind:checked={row.include} />
						<div class="flex-1 min-w-0">
							<div class="font-semibold break-words">{row.text}</div>
							<div class="text-sm flex flex-wrap items-center gap-1">
								<span aria-hidden="true">→</span>
								{#if row.choice?.custom}
									<span>{$t('ingredientMatch.customDensity')}</span>
									<span class="opacity-60">({row.choice.gramsPerCup} g/cup)</span>
								{:else if row.choice}
									<span class="break-words">{row.choice.name}</span>
									<span class="opacity-60">({row.choice.gramsPerCup} g/cup)</span>
								{:else}
									<span class="italic opacity-70">{$t('ingredientMatch.noMatch')}</span>
								{/if}
								{#if sameChoice(row.choice, row.current)}
									<Badge size="sm" style="soft" color={confidenceColor[row.confidence]}>
										{$t(
											row.confidence === 'confirmed' && !row.mine
												? 'ingredientMatch.savedByOthers'
												: `ingredientMatch.confidence.${row.confidence}`
										)}
									</Badge>
								{:else}
									<Badge size="sm" style="soft" color="info">
										{$t('ingredientMatch.changed')}
									</Badge>
								{/if}
							</div>
						</div>
						<div class="flex gap-1 shrink-0">
							{#if !row.searching}
								<Button size="xs" style="ghost" color="primary" onclick={() => startSearch(row)}>
									{$t('ingredientMatch.change')}
								</Button>
							{/if}
							{#if !row.settingDensity}
								<Button
									size="xs"
									style="ghost"
									color="primary"
									onclick={() => (row.settingDensity = true)}>
									{$t('ingredientMatch.setDensity')}
								</Button>
							{/if}
							{#if row.confidence === 'confirmed' && row.mine}
								<Button
									size="xs"
									style="ghost"
									color="error"
									disabled={saving}
									onclick={() => forget(row)}>
									{$t('ingredientMatch.forget')}
								</Button>
							{/if}
						</div>
					</div>
					{#if row.searching}
						<div class="mt-2 ml-7">
							<input
								type="search"
								class="input input-sm w-full"
								aria-label={$t('ingredientMatch.search')}
								placeholder={$t('ingredientMatch.search')}
								bind:value={row.query}
								oninput={() => onQueryInput(row)} />
							<ul class="menu menu-sm p-0 mt-1">
								{#if row.searched && row.results.length === 0}
									<li class="menu-disabled">
										<span>{$t('ingredientMatch.nothingFound')}</span>
									</li>
								{/if}
								{#each row.results as result (result.name)}
									<li>
										<button
											type="button"
											class:menu-active={!row.choice?.custom && row.choice?.name === result.name}
											onclick={() => choose(row, result)}>
											<span class="flex-1 text-left">{result.name}</span>
											<span class="opacity-60">{result.gramsPerCup} g/cup</span>
										</button>
									</li>
								{/each}
							</ul>
						</div>
					{/if}
					{#if row.settingDensity}
						<div class="mt-2 ml-7 border-t border-base-300 pt-2">
							<p class="text-sm font-medium mb-2">{$t('ingredientMatch.density.title')}</p>
							<DensityPicker
								label={row.text}
								value={row.choice?.gramsPerCup ?? null}
								onChange={(gramsPerCup) => setCustom(row, gramsPerCup)} />
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if feedbackCode}
			<FeedbackMessage messageCode={feedbackCode} />
		{/if}
		<div class="modal-action">
			<Button style="outline" onclick={() => (isOpen = false)}>{$t('common.cancel')}</Button>
			<Button disabled={saving || toSave.length === 0} onclick={save}>
				{$t('ingredientMatch.save', { count: toSave.length })}
			</Button>
		</div>
	</Dialog>
{/if}
