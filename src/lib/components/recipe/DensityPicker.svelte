<script>
	import {
		DENSITY_ANCHORS,
		MAX_CUSTOM_GRAMS_PER_CUP,
		MEASURE_CUPS,
		densityFromWeighing,
		densityToSlider,
		nearestAnchors,
		sliderToDensity
	} from '$lib/utils/density.js'
	import { t } from '$lib/stores/locale.js'

	/**
	 * Set an ingredient's density by hand: a slider from the lightest ingredients (flakes,
	 * popcorn) to the heaviest (honey) with familiar ingredients to compare against, an exact
	 * grams-per-cup box, and a helper that works it out from weighing a spoon or cup.
	 */

	/** @type {{ value: number | null, onChange: (gramsPerCup: number) => void, label: string }} */
	let { value, onChange, label } = $props()

	const sliderValue = $derived(value === null ? densityToSlider(237) : densityToSlider(value))
	const nearby = $derived(value === null ? null : nearestAnchors(value))

	let weighedGrams = $state('')
	let weighedMeasure = $state('tablespoon')
	const weighed = $derived(
		densityFromWeighing(Number(String(weighedGrams).replace(',', '.')), weighedMeasure)
	)

	/** @param {Event} event */
	function onSlide(event) {
		onChange(sliderToDensity(Number(/** @type {HTMLInputElement} */ (event.target).value)))
	}

	/** @param {Event} event */
	function onTyped(event) {
		const typed = Number(/** @type {HTMLInputElement} */ (event.target).value)
		if (Number.isFinite(typed) && typed > 0 && typed <= MAX_CUSTOM_GRAMS_PER_CUP) onChange(typed)
	}
</script>

<div class="space-y-3" data-testid="density-picker">
	<div>
		<div class="flex items-center justify-between gap-2 text-sm mb-1">
			<span class="opacity-70">{$t('ingredientMatch.density.lighter')}</span>
			<label class="flex items-center gap-1">
				<input
					type="number"
					min="0.1"
					max={MAX_CUSTOM_GRAMS_PER_CUP}
					step="any"
					inputmode="decimal"
					class="input input-xs w-20 text-right"
					aria-label={$t('ingredientMatch.density.gramsPerCup', { name: label })}
					value={value ?? ''}
					onchange={onTyped} />
				<span>g/cup</span>
			</label>
			<span class="opacity-70">{$t('ingredientMatch.density.heavier')}</span>
		</div>
		<input
			type="range"
			min="0"
			max="1000"
			class="range range-primary range-sm w-full"
			aria-label={$t('ingredientMatch.density.slider', { name: label })}
			value={sliderValue}
			oninput={onSlide} />
		{#if nearby}
			<p class="text-xs opacity-70 mt-1">
				{#if nearby.lighter && nearby.heavier}
					{$t('ingredientMatch.density.between', {
						lighter: $t(`ingredientMatch.anchor.${nearby.lighter.key}`),
						heavier: $t(`ingredientMatch.anchor.${nearby.heavier.key}`)
					})}
				{:else if nearby.heavier}
					{$t('ingredientMatch.density.lighterThan', {
						name: $t(`ingredientMatch.anchor.${nearby.heavier.key}`)
					})}
				{:else if nearby.lighter}
					{$t('ingredientMatch.density.heavierThan', {
						name: $t(`ingredientMatch.anchor.${nearby.lighter.key}`)
					})}
				{/if}
			</p>
		{/if}
	</div>

	<div>
		<p class="text-xs opacity-70 mb-1">{$t('ingredientMatch.density.likeHint')}</p>
		<div class="flex flex-wrap gap-1">
			{#each DENSITY_ANCHORS as anchor (anchor.key)}
				<button
					type="button"
					class={`btn btn-xs ${value === anchor.gramsPerCup ? 'btn-primary' : 'btn-soft'}`}
					onclick={() => onChange(anchor.gramsPerCup)}>
					{$t(`ingredientMatch.anchor.${anchor.key}`)}
					<span class="opacity-60">{anchor.gramsPerCup}</span>
				</button>
			{/each}
		</div>
	</div>

	<div>
		<p class="text-xs opacity-70 mb-1">{$t('ingredientMatch.density.weighHint')}</p>
		<div class="flex flex-wrap items-center gap-1 text-sm">
			<input
				type="text"
				inputmode="decimal"
				class="input input-xs w-16"
				aria-label={$t('ingredientMatch.density.weighedGrams')}
				bind:value={weighedGrams} />
			<span>{$t('ingredientMatch.density.gramsIn')}</span>
			<select
				class="select select-xs w-auto"
				aria-label={$t('ingredientMatch.density.weighedMeasure')}
				bind:value={weighedMeasure}>
				{#each Object.keys(MEASURE_CUPS) as measure (measure)}
					<option value={measure}>{$t(`ingredientMatch.measure.${measure}`)}</option>
				{/each}
			</select>
			<button
				type="button"
				class="btn btn-xs btn-primary"
				disabled={weighed === null || weighed > MAX_CUSTOM_GRAMS_PER_CUP}
				onclick={() => weighed !== null && onChange(weighed)}>
				{weighed === null
					? $t('ingredientMatch.density.use')
					: $t('ingredientMatch.density.useValue', { value: weighed })}
			</button>
		</div>
	</div>
</div>
