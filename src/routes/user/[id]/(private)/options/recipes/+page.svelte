<script>
	import { untrack } from 'svelte'
	import { systems, languages } from '$lib/utils/config.js'
	import { invalidateAll } from '$app/navigation'
	import FeedbackMessage from '$lib/components/ui/FeedbackMessage.svelte'
	import Button from '$lib/components/ui/Button.svelte'
	import Checkbox from '$lib/components/ui/Form/Checkbox.svelte'
	import Dropdown from '$lib/components/ui/Form/Dropdown.svelte'
	import { t } from '$lib/stores/locale.js'

	/** @type {{data: any}} */
	let { data } = $props()
	const { user, semanticEnabled } = $state(untrack(() => data))
	let settingsFeedback = $state('')
	let savedLanguage = $state(user.language)
	let linkOnlyCount = $state(untrack(() => data.linkOnlyPhotoCount ?? 0))
	let downloadingImages = $state(false)
	let imagesFeedback = $state('')

	async function downloadMissingImages() {
		downloadingImages = true
		imagesFeedback = ''
		try {
			const res = await fetch(`/api/user/${user.userId}/photos/download-missing`, {
				method: 'POST'
			})
			const result = await res.json()
			linkOnlyCount = result.failed?.length ?? linkOnlyCount
			imagesFeedback = $t('recipePrefs.missingImagesResult', {
				downloaded: result.downloaded ?? 0,
				failed: result.failed?.length ?? 0
			})
		} catch {
			imagesFeedback = $t('recipePrefs.missingImagesFail')
		} finally {
			downloadingImages = false
		}
	}

	$effect(() => {
		if (user && user.showNotesDescription === undefined) {
			user.showNotesDescription = true
		}
		if (user && user.showUnitButtons === undefined) {
			user.showUnitButtons = false
		}
		if (user && user.showDisplayToggles === undefined) {
			user.showDisplayToggles = true
		}
	})

	async function updateSettings(event) {
		event.preventDefault()
		const languageChanged = user.language !== savedLanguage
		const response = await fetch(`/api/user/${user.userId}`, {
			method: 'PUT',
			headers: {
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(user)
		})
		if (response.ok) {
			settingsFeedback = 'recipePrefs.msg.updated'
			savedLanguage = user.language
			if (languageChanged) {
				await invalidateAll()
				window.location.reload()
			}
		} else {
			settingsFeedback = 'recipePrefs.msg.updateFail'
		}
	}
</script>

<form
	method="POST"
	action="?/updateSettings"
	onsubmit={updateSettings}
	class="flex flex-col gap-4 w-full md:w-2/3 lg:w-1/2">
	<Dropdown
		name="language"
		options={languages}
		bind:selected={user.language}
		legend={$t('recipePrefs.language')} />
	<Dropdown
		name="system"
		options={systems}
		bind:selected={user.units}
		legend={$t('recipePrefs.system')} />
	<Checkbox
		name="Skip Small"
		bind:checked={user.skipSmallUnits}
		legend={$t('recipePrefs.skipSmallUnits')}
		size="sm"
		color="neutral">
		{user.skipSmallUnits ? $t('recipePrefs.skipSmallUnitsOn') : $t('recipePrefs.skipSmallUnitsOff')}
	</Checkbox>
	<Checkbox
		name="showUnitButtons"
		bind:checked={user.showUnitButtons}
		size="sm"
		color="neutral"
		legend={$t('recipePrefs.showUnitButtons')}>
		{user.showUnitButtons
			? $t('recipePrefs.showUnitButtonsOn')
			: $t('recipePrefs.showUnitButtonsOff')}
	</Checkbox>
	<Checkbox
		name="showDisplayToggles"
		bind:checked={user.showDisplayToggles}
		size="sm"
		color="neutral"
		legend={$t('recipePrefs.showDisplayToggles')}>
		{user.showDisplayToggles
			? $t('recipePrefs.showDisplayTogglesOn')
			: $t('recipePrefs.showDisplayTogglesOff')}
	</Checkbox>
	<Checkbox
		name="Volumetric Match Display"
		bind:checked={user.ingMatch}
		size="sm"
		color="neutral"
		legend={$t('recipePrefs.volumetricMatch')}>
		{user.ingMatch ? $t('recipePrefs.volumetricMatchOn') : $t('recipePrefs.volumetricMatchOff')}
	</Checkbox>
	<Checkbox
		name="Display Original"
		bind:checked={user.ingOriginal}
		size="sm"
		color="neutral"
		legend={$t('recipePrefs.displayOriginal')}>
		{user.ingOriginal ? $t('recipePrefs.displayOriginalOn') : $t('recipePrefs.displayOriginalOff')}
	</Checkbox>
	<Checkbox
		name="Display Symbols"
		bind:checked={user.ingSymbol}
		size="sm"
		color="neutral"
		legend={$t('recipePrefs.displaySymbols')}>
		{user.ingSymbol ? $t('recipePrefs.displaySymbolsOn') : $t('recipePrefs.displaySymbolsOff')}
	</Checkbox>
	<Checkbox
		name="Display Nutrition"
		bind:checked={user.displayNutrition}
		size="sm"
		color="neutral"
		legend={$t('recipePrefs.displayNutrition')}>
		{user.displayNutrition
			? $t('recipePrefs.displayNutritionOn')
			: $t('recipePrefs.displayNutritionOff')}
	</Checkbox>
	<div class={!semanticEnabled ? 'opacity-50' : ''}>
		<Checkbox
			name="showSimilarRecipes"
			bind:checked={user.showSimilarRecipes}
			size="sm"
			color="neutral"
			legend={$t('recipePrefs.similarRecipes')}
			disabled={!semanticEnabled}>
			{#if !semanticEnabled}
				{$t('recipePrefs.similarRecipesDisabled')}
			{:else if user.showSimilarRecipes}
				{$t('recipePrefs.similarRecipesOn')}
			{:else}
				{$t('recipePrefs.similarRecipesOff')}
			{/if}
		</Checkbox>
	</div>
	<Checkbox
		name="showNotesDescription"
		bind:checked={user.showNotesDescription}
		size="sm"
		color="neutral"
		legend={$t('recipePrefs.showNotesDescription')}>
		{user.showNotesDescription
			? $t('recipePrefs.showNotesDescriptionOn')
			: $t('recipePrefs.showNotesDescriptionOff')}
	</Checkbox>
	<Checkbox
		name="Display Extra"
		bind:checked={user.ingExtra}
		size="sm"
		color="neutral"
		legend={$t('recipePrefs.displayExtra')}>
		{user.ingExtra ? $t('recipePrefs.displayExtraOn') : $t('recipePrefs.displayExtraOff')}
	</Checkbox>
	<footer>
		<Button type="submit">{$t('common.update')}</Button>
		<FeedbackMessage message={settingsFeedback ? $t(settingsFeedback) : ''} />
	</footer>
</form>

{#if linkOnlyCount > 0}
	<!-- Missing images (maintenance action, styled like the recipe visibility actions) -->
	<div class="flex flex-col gap-2 mt-8 w-full md:w-2/3 lg:w-1/2">
		<h2 class="prose max-w-none mb-2">{$t('recipePrefs.missingImagesTitle')}</h2>
		<p class="text-sm text-base-content/70">
			{$t('recipePrefs.missingImagesHint', { count: linkOnlyCount })}
		</p>
		<div>
			<Button
				type="button"
				color="info"
				style="outline"
				loading={downloadingImages}
				disabled={downloadingImages}
				onclick={downloadMissingImages}>
				{$t('recipePrefs.missingImagesButton')}
			</Button>
		</div>
	</div>
{/if}
<FeedbackMessage message={imagesFeedback} />
