<script>
	import { addIngredientToShoppingList } from '$lib/utils/crud'
	import { shoppingItemFromIngredient } from '$lib/utils/shopping'
	import {
		formatScaledQuantity,
		formatUnit,
		normalizeScale,
		scaledQuantityForPlural
	} from '$lib/utils/ingredientAmount'
	import Shopping from '$lib/components/svg/Shopping.svelte'
	import Warning from '$lib/components/svg/Warning.svelte'
	import Badge from '$lib/components/ui/Badge.svelte'
	import { i18nMap } from '$lib/submodules/recipe-ingredient-parser/src/i18n'
	import { t } from '$lib/stores/locale.js'

	/** @type {{ingredient: any, ingredientIndex?: number, scale: any, displayExtra: any, showExtraToggle?: boolean, displayDryMatch: any, displayOriginal: any, displaySymbol?: boolean, selectedSystem: any, recipeUid: any, userLanguage?: string, onCheckMatch?: (matchText: string) => void}} */
	let {
		ingredient,
		ingredientIndex = 0,
		scale,
		displayExtra,
		showExtraToggle = true,
		displayDryMatch,
		displaySymbol,
		displayOriginal,
		selectedSystem,
		recipeUid,
		userLanguage = 'eng',
		onCheckMatch
	} = $props()

	// Density matches worth a second look: anything but a saved or exact name match
	const matchFlagText = $derived(
		ingredient.densityUnknown
			? $t('recipeView.densityUnknownFlag')
			: $t('recipeView.matchFlag', { name: ingredient.dryIngredient?.name ?? '—' })
	)
	const needsMatchCheck = $derived(
		['likely', 'guess', 'none'].includes(ingredient.matchConfidence) && !!ingredient.matchText
	)

	let scaleIng = $derived(normalizeScale(scale))

	let struckThrough = $state(false)
	let isHighlighted = $state(false)
	let showAlternatives = $state(false)
	// Per-line choice to show or hide the extra text; until then the user's default applies
	let extraOpen = $state(/** @type {boolean|null} */ (null))
	const showExtra = $derived(extraOpen ?? !!displayExtra)

	// Step 2: Modify handleClick to toggle the struckThrough state
	function handleClick() {
		struckThrough = !struckThrough // Toggle the state
	}

	async function handleAddToShoppingList(ingredient) {
		// Send the amount as shown: scaled and in the selected unit system
		const item = shoppingItemFromIngredient(ingredient, scaleIng, recipeUid)
		let response = await addIngredientToShoppingList(item)

		if (response.success) {
			isHighlighted = true
			setTimeout(() => (isHighlighted = false), 1000) // Reset the flag after 1 second

			// Optionally, show a success message or perform other actions
		} else {
			// Handle error case, maybe show an error message to the user
		}
	}

	const formatQuantity = (qty, min, max, unit = null) =>
		formatScaledQuantity(qty, min, max, unit, scaleIng, selectedSystem, userLanguage)

	const renderUnit = (entry, qtyScaled) => formatUnit(entry, qtyScaled, displaySymbol)

	const stopExtras = ['and', 'or']
	const extraText = $derived.by(() => {
		if (!ingredient.additional) return null
		const parts = ingredient.additional
			.split(',')
			.map((p) => p.trim())
			.filter(Boolean)
			.filter((p) => !stopExtras.includes(p.toLowerCase()) && p.length > 2)
		return parts.length ? parts.join(', ') : null
	})

	const inlineAlternatives = $derived.by(() =>
		(ingredient.alternatives || []).filter(
			(alt) =>
				(alt.quantity === null || alt.quantity === undefined) &&
				(!alt.unit || alt.unit === null) &&
				alt.ingredient &&
				alt.ingredient.trim().length > 0
		)
	)

	const panelAlternatives = $derived.by(() =>
		(ingredient.alternatives || []).filter(
			(alt) =>
				!(alt.quantity === null || alt.quantity === undefined) || (alt.unit && alt.unit !== null)
		)
	)

	const badgeLabels = $derived.by(() => {
		const langData = i18nMap[userLanguage] ?? i18nMap.eng
		return langData.badgeLabels ?? i18nMap.eng.badgeLabels
	})

	function parseMarkdownHeading(line) {
		if (typeof line !== 'string') return null
		const match = line.match(/^\s*(#{1,6})\s+(.+?)\s*$/)
		if (!match) return null

		return {
			level: match[1].length,
			text: match[2]
		}
	}

	const markdownHeading = $derived.by(() =>
		parseMarkdownHeading(ingredient?.originalString ?? ingredient?.ingredient)
	)

	const headingLevelClasses = {
		1: 'text-xl font-bold',
		2: 'text-lg font-semibold',
		3: 'text-base font-semibold',
		4: 'text-sm font-semibold',
		5: 'text-sm font-medium uppercase tracking-wide',
		6: 'text-xs font-medium uppercase tracking-wide'
	}

	function getHeadingClasses(level, index) {
		const sizeClasses = headingLevelClasses[level] ?? headingLevelClasses[3]
		const spacingClasses = index === 0 ? 'mt-0 mb-1' : 'mt-2 mb-1'
		return `${spacingClasses} leading-tight ${sizeClasses}`
	}

	const displayQuantityText = $derived(
		formatQuantity(ingredient.quantity, ingredient.minQty, ingredient.maxQty, ingredient.unit)
	)
	const displayQuantityForPlural = $derived(scaledQuantityForPlural(ingredient, scaleIng))
</script>

<div class="ingredient-line" class:highlight={isHighlighted}>
	<button class="add-btn" onclick={() => handleAddToShoppingList(ingredient)}>
		<Shopping width="10px" fill="white" />
	</button>
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div onclick={handleClick}>
		{#if typeof ingredient.ingredient === 'string'}
			{#if ingredient.ingredient.trim() === ''}
				<li class:struck={struckThrough}>
					{ingredient.originalString}
				</li>
			{:else if markdownHeading}
				<div data-heading>
					<svelte:element
						this={`h${markdownHeading.level}`}
						class={getHeadingClasses(markdownHeading.level, ingredientIndex)}>
						{markdownHeading.text}
					</svelte:element>
				</div>
			{:else}
				<li class:struck={struckThrough}>
					{#if displayOriginal}
						<i>{ingredient.originalString}</i>
					{:else}
						<strong>
							{displayQuantityText}
						</strong>
						<i>
							{#if ingredient.unit && ingredient.unit !== 'q.b.'}
								{#if displaySymbol && ingredient.symbol}
									{ingredient.symbol}
								{:else}
									{displayQuantityForPlural > 1 && ingredient.unitPlural
										? ingredient.unitPlural
										: ingredient.unit}
								{/if}
							{/if}
						</i>
						<span>
							<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised with getSanitizedHTML (view page) -->
							{@html ingredient.ingredient}
							{#if extraText && showExtraToggle}
								<button
									type="button"
									class="extra-toggle"
									class:open={showExtra}
									aria-label={$t('recipeView.toggleExtra')}
									title={$t('recipeView.toggleExtra')}
									aria-expanded={showExtra}
									onclick={(event) => {
										event.stopPropagation()
										extraOpen = !showExtra
									}}>
									{#if showExtra}
										<i>{extraText}</i>
									{:else}
										<span aria-hidden="true">…</span>
									{/if}
								</button>
							{:else if extraText && showExtra}
								<i> | {extraText}</i>
							{/if}
							{#if inlineAlternatives.length}
								<span class="inline-alts">
									| {inlineAlternatives.map((alt) => alt.ingredient).join(' | ')}
								</span>
							{/if}
							{#if displayDryMatch && ingredient.dryIngredient}
								<i>
									| {ingredient.dryIngredient.custom
										? $t('ingredientMatch.customDensity')
										: ingredient.dryIngredient.name} ({ingredient.dryIngredient.gramsPerCup} g/cup)
								</i>
								{#if ingredient.matchConfidence}
									<small class="muted">
										· {$t(`ingredientMatch.confidence.${ingredient.matchConfidence}`)}
									</small>
								{/if}
							{/if}
							{#if onCheckMatch && needsMatchCheck}
								<button
									type="button"
									class={`match-flag tooltip ${ingredient.matchConfidence === 'likely' ? 'text-warning' : 'text-error'}`}
									data-tip={matchFlagText}
									aria-label={matchFlagText}
									onclick={(event) => {
										event.stopPropagation()
										onCheckMatch(ingredient.matchText)
									}}>
									<Warning width="14px" height="14px" />
								</button>
							{/if}
							{#if ingredient.densityUnknown}
								*
							{/if}
							{#if ingredient.instructions && ingredient.instructions.length}
								<small class="muted">
									— {ingredient.instructions.join(', ')}
								</small>
							{/if}
							{#if ingredient.multiplier && ingredient.perItemQuantity}
								<small class="muted">
									(per item:
									{formatQuantity(
										ingredient.perItemQuantity,
										ingredient.perItemMinQty,
										ingredient.perItemMaxQty,
										ingredient.unit
									)}
									{#if ingredient.unit}
										<!-- eslint-disable-next-line svelte/no-useless-mustaches -- forces a space -->
										{' '}
										{renderUnit(
											ingredient,
											ingredient.perItemQuantity ? ingredient.perItemQuantity * scaleIng : 0
										)}
									{/if}
									)
								</small>
							{/if}
							{#if panelAlternatives.length}
								<button
									class="alt-toggle"
									type="button"
									aria-label={$t('recipeView.toggleAlternatives')}
									aria-expanded={showAlternatives}
									onclick={(event) => {
										event.stopPropagation()
										showAlternatives = !showAlternatives
									}}>
									<span class="chevron" aria-hidden="true">▸</span>
								</button>
							{/if}
							{#if ingredient.approx}
								<Badge color="secondary" style="outline" title={badgeLabels.approx.title}>
									{badgeLabels.approx.short}
								</Badge>
							{/if}
							{#if ingredient.optional}
								<Badge color="secondary" style="outline" title={badgeLabels.optional.title}>
									{badgeLabels.optional.short}
								</Badge>
							{/if}
							{#if ingredient.toServe}
								<Badge color="secondary" style="outline" title={badgeLabels.toServe.title}>
									{badgeLabels.toServe.short}
								</Badge>
							{/if}
							{#if ingredient.toTaste}
								<Badge color="secondary" style="outline" title={badgeLabels.toTaste.title}>
									{badgeLabels.toTaste.short}
								</Badge>
							{/if}
						</span>
					{/if}
				</li>
			{/if}
		{/if}
	</div>
</div>
{#if panelAlternatives.length && showAlternatives}
	<div class="alts-panel">
		<ul>
			{#each panelAlternatives as alt, i (i)}
				{#if alt}
					<li>
						{#if alt.quantity !== null && alt.quantity !== undefined}
							<strong>
								{formatQuantity(alt.quantity, alt.minQty, alt.maxQty, alt.unit)}
							</strong>
						{/if}
						{#if alt.unit}
							<i>
								{renderUnit(alt, alt.quantity ? alt.quantity * scaleIng : alt.quantity)}
							</i>
						{/if}
						<span>{alt.ingredient}</span>
						{#if alt.additional}
							<small class="muted"> — {alt.additional}</small>
						{/if}
						{#if alt.instructions && alt.instructions.length}
							<small class="muted">
								— {alt.instructions.join(', ')}
							</small>
						{/if}
						<span class="alt-badges">
							{#if alt.unit || (alt.quantity !== null && alt.quantity !== undefined)}
								<Badge color="primary" style="outline">{$t('recipeView.altUnit')}</Badge>
							{/if}
							{#if alt.ingredient}
								<Badge color="primary" style="outline">{$t('recipeView.altIngredient')}</Badge>
							{/if}
						</span>
					</li>
				{/if}
			{/each}
		</ul>
	</div>
{/if}

<style lang="scss">
	li {
		list-style-type: none;
	}

	.struck {
		text-decoration: line-through;
	}

	.ingredient-line {
		display: flex;
		gap: 10px;
		position: relative;
		padding-left: 3px;
		transition: background-color 0.3s ease;
		&:hover {
			background-color: var(--pico-secondary-focus);
			border-radius: 5px;
		}

		.add-btn {
			position: absolute;
			left: 0;
			transform: translateX(-100%);
			padding: 0 0.2rem;
			margin-bottom: 0.1rem;
			max-height: 33px;
			opacity: 0;
			visibility: hidden;
			transition:
				opacity 0.3s ease,
				visibility 0s linear 0.3s;
		}

		&:hover .add-btn,
		&:focus-within .add-btn {
			opacity: 1;
			visibility: visible;
			transition-delay: 0s;
		}
	}

	@keyframes highlight {
		0% {
			background-color: initial;
		}
		50% {
			background-color: var(--pico-primary);
		}
		100% {
			background-color: initial;
		}
	}

	.highlight {
		animation: highlight 1s; /* Adjust the duration as needed */
	}

	.muted {
		color: var(--pico-muted-color);
	}

	.inline-alts {
		margin-left: 0.25rem;
	}

	.match-flag {
		background: transparent;
		border: none;
		padding: 0 0.15rem;
		cursor: pointer;
		vertical-align: middle;
	}

	.extra-toggle {
		background: transparent;
		border: 1px solid transparent;
		border-radius: 999px;
		color: color-mix(in oklab, var(--color-base-content) 65%, transparent);
		cursor: pointer;
		font: inherit;
		line-height: 1;
		padding: 0.1rem 0.4rem;
		margin: 0 0.15rem;
		vertical-align: baseline;
		&:not(.open) {
			border-color: currentColor;
			font-size: 0.75em;
			letter-spacing: 0.05em;
		}
		&.open {
			padding: 0 0.15rem;
			text-align: left;
		}
		&:hover,
		&:focus-visible {
			color: var(--color-base-content);
		}
	}

	.alt-toggle {
		background: transparent;
		border: none;
		color: var(--pico-muted-color);
		cursor: pointer;
		padding: 0 0.25rem;
		margin: 0 0.35rem;
	}

	.alt-toggle .chevron {
		display: inline-block;
		transition: transform 0.2s ease;
	}

	.alt-toggle[aria-expanded='true'] .chevron {
		transform: rotate(90deg);
	}

	.alts-panel {
		margin-left: 1.5rem;
		margin-top: 0.1rem;
		margin: 0.1rem 0;
		border-radius: 0.2rem;
		background: var(--pico-primary-focus);
	}

	.alts-panel ul {
		list-style: none;
		padding-left: 0.2rem;
		margin: 0.1rem 0 0 0;
	}

	.alt-badges {
		display: inline-flex;
		gap: 0.25rem;
		margin-right: 0.35rem;
	}
</style>
