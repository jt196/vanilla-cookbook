<script>
	import { localDateAndTime } from '$lib/utils/dateTime'
	import StarRating from '$lib/components/ui/StarRating.svelte'
	import InfoText from '$lib/components/ui/InfoText.svelte'
	import { durationToText } from '$lib/utils/parse/parseHelpers'
	import { langToBcp47 } from '$lib/i18n/index.js'
	import { t, langStore } from '$lib/stores/locale.js'
	import { isIsoDuration } from '$lib/utils/recipeTime'
	import InlineEdit from '$lib/components/recipe/InlineEdit.svelte'

	/** @type {{recipe: any, recipeRatingChanged?: (rating: number) => void, scaledServings?: any, canRate?: boolean, editing?: boolean, onSaveFields?: (values: Record<string, string>) => Promise<boolean>}} */
	let {
		recipe,
		recipeRatingChanged,
		scaledServings,
		canRate = false,
		editing = false,
		onSaveFields = async () => false
	} = $props()

	/**
	 * A stored time as the user would type it: ISO 8601 shown in their language.
	 * @param {string | null | undefined} value
	 * @returns {string}
	 */
	const timeText = (value) =>
		isIsoDuration(value)
			? durationToText(/** @type {string} */ (value).trim(), langToBcp47($langStore))
			: (value ?? '')

	const timeFields = $derived([
		{
			key: 'prep_time',
			label: $t('recipe.prepTime'),
			value: timeText(recipe?.prep_time),
			placeholder: $t('recipeForm.prepTimePlaceholder')
		},
		{
			key: 'cook_time',
			label: $t('recipe.cookTime'),
			value: timeText(recipe?.cook_time),
			placeholder: $t('recipeForm.cookTimePlaceholder')
		},
		{
			key: 'total_time',
			label: $t('recipe.totalTime'),
			value: timeText(recipe?.total_time),
			placeholder: $t('recipeForm.totalTimePlaceholder')
		}
	])

	// Prep/cook/total times that are set; imports may store ISO 8601 durations, shown as text
	const times = $derived(
		[
			['recipe.prepTime', recipe?.prep_time],
			['recipe.cookTime', recipe?.cook_time],
			['recipe.totalTime', recipe?.total_time]
		]
			.filter(([, value]) => value?.trim())
			.map(([key, value]) => ({
				key,
				value: durationToText(value.trim(), langToBcp47($langStore))
			}))
	)
</script>

<div class="card bg-base-300 shadow-md p-6">
	<InlineEdit
		{editing}
		fields={[
			{
				key: 'name',
				label: $t('recipeForm.name'),
				value: recipe?.name,
				placeholder: $t('recipeForm.namePlaceholder')
			}
		]}
		onSave={onSaveFields}>
		<h1 class="text-3xl md:text-4xl font-bold mb-4">{recipe?.name}</h1>
	</InlineEdit>

	<InfoText class="my-2">
		{$t('recipe.created')}
		<span class="italic">{localDateAndTime(recipe.created)}</span>
	</InfoText>

	<InlineEdit
		{editing}
		empty={!recipe?.source && !recipe?.source_url}
		addLabel={$t('recipe.addField', { field: $t('recipe.source') })}
		fields={[
			{
				key: 'source',
				label: $t('recipeForm.source'),
				value: recipe?.source,
				placeholder: $t('recipeForm.sourcePlaceholder')
			},
			{
				key: 'source_url',
				label: $t('recipeForm.sourceUrl'),
				value: recipe?.source_url,
				placeholder: 'https://grannysrecipes.com'
			}
		]}
		onSave={onSaveFields}>
		{#if recipe?.source || recipe?.source_url}
			<InfoText class="my-2">
				{#if recipe?.source && recipe?.source_url}
					{$t('recipe.sourceLabel')}
					<a
						href={recipe.source_url}
						target="_blank"
						rel="noopener noreferrer"
						class="link link-primary">
						{recipe.source}
					</a>
				{:else if recipe?.source}
					{$t('recipe.sourceLabel')} {recipe.source}
				{:else if recipe?.source_url}
					<a
						href={recipe.source_url}
						target="_blank"
						rel="noopener noreferrer"
						class="link link-primary">
						{$t('recipe.source')}
					</a>
				{/if}
			</InfoText>
		{/if}
	</InlineEdit>
	{#if recipe?.parentRecipeId}
		<InfoText class="my-2">
			<a href={`/recipe/${recipe.parentRecipeId}/view/`} class="link link-primary">
				{$t('recipe.forkedFrom', { name: recipe.parentRecipe?.name ?? 'Recipe' })}
			</a>
		</InfoText>
	{/if}

	<div class="my-2">
		<StarRating
			rating={recipe.rating}
			editable={canRate}
			ratingChanged={(newRating) => {
				recipeRatingChanged?.(newRating)
			}} />
	</div>

	<InlineEdit
		{editing}
		empty={!recipe?.servings}
		addLabel={$t('recipe.addField', { field: $t('recipe.servings') })}
		fields={[
			{
				key: 'servings',
				label: $t('recipeForm.servings'),
				value: recipe?.servings,
				placeholder: $t('recipeForm.servingsPlaceholder')
			}
		]}
		onSave={onSaveFields}>
		{#if scaledServings}
			<p class="text-base font-medium my-2">{$t('recipe.servingsLabel')} {scaledServings}</p>
		{/if}
	</InlineEdit>

	<InlineEdit
		{editing}
		empty={!times.length}
		addLabel={$t('recipe.addField', { field: timeFields.map((f) => f.label).join(' / ') })}
		fields={timeFields}
		onSave={onSaveFields}>
		{#if times.length}
			<div class="flex flex-wrap gap-x-6 gap-y-1 my-2">
				{#each times as time (time.key)}
					<p class="text-base font-medium">{$t(time.key)}: {time.value}</p>
				{/each}
			</div>
		{/if}
	</InlineEdit>
</div>
