<script>
	import { ingredientProcess, scaleNumbersInString } from '$lib/utils/filters'
	import { normalizeIngredient } from '$lib/utils/converter'
	import { determineSystem, parseRecipeText } from '$lib/utils/converter'
	import { getSanitizedHTML } from '$lib/utils/render'
	import { onMount, onDestroy, untrack } from 'svelte'
	import { setupWakeLock, cleanupWakeLock } from '$lib/utils/wakeLock.js'
	import { rememberRecipe } from '$lib/utils/recentRecipes'

	import RecipeViewButtons from '$lib/components/recipe/RecipeViewButtons.svelte'
	import RecipeViewCover from '$lib/components/recipe/RecipeViewCover.svelte'
	import RecipeViewAbout from '$lib/components/recipe/RecipeViewAbout.svelte'
	import RecipeViewDesc from '$lib/components/recipe/RecipeViewDesc.svelte'
	import RecipeViewIngs from '$lib/components/recipe/RecipeViewIngs.svelte'
	import RecipeViewNutrition from '$lib/components/recipe/RecipeViewNutrition.svelte'
	import RecipeViewEquipment from '$lib/components/recipe/RecipeViewEquipment.svelte'
	import RecipeViewOtherPhotos from '$lib/components/recipe/RecipeViewOtherPhotos.svelte'
	import RecipeViewDirections from '$lib/components/recipe/RecipeViewDirections.svelte'
	import RecipeViewNotes from '$lib/components/recipe/RecipeViewNotes.svelte'
	import FeedbackMessage from '$lib/components/ui/FeedbackMessage.svelte'
	import Toggle from '$lib/components/ui/Form/Toggle.svelte'
	import Carousel from '$lib/components/ui/Carousel.svelte'
	import CarouselItem from '$lib/components/ui/CarouselItem.svelte'
	import RecipePhotoCard from '$lib/components/recipe/RecipePhotoCard.svelte'
	import InlineEdit from '$lib/components/recipe/InlineEdit.svelte'
	import RecipeAIDialog from '$lib/components/recipe/RecipeAIDialog.svelte'
	import Bolt from '$lib/components/svg/Bolt.svelte'
	import InfoText from '$lib/components/ui/InfoText.svelte'
	import Button from '$lib/components/ui/Button.svelte'
	import { pickRecipeText } from '$lib/utils/recipeEdit'
	import { sortByDate } from '$lib/utils/sorting.js'
	import {
		cleanupRecipeText,
		createRecipe,
		patchRecipe,
		recipeRatingChange,
		updatePhotos
	} from '$lib/utils/crud.js'
	import { stripIngredientMarkers } from '$lib/utils/ingredientMarkers'
	import { goto } from '$app/navigation'
	import { get } from 'svelte/store'
	import { t } from '$lib/stores/locale.js'

	/** @type {{data: any}} */
	let { data = $bindable() } = $props()
	let isLoading = $state(true)

	let { recipe, viewUser, viewMode, logs, recUser, aiEnabled, semanticEnabled } = $state(data)
	$effect(() => {
		;({ recipe, viewUser, logs, recUser, aiEnabled, semanticEnabled } = data)
	})

	let similarRecipes = $state(
		/** @type {Array<{uid:string,name:string,photos:Array<{id:string}>,image_url?:string}>} */ ([])
	)

	const showSimilarStrip = $derived(semanticEnabled && (viewUser?.showSimilarRecipes ?? true))
	const showNotesDescription = $derived(viewUser?.showNotesDescription ?? false)

	// Parse the lowest number from the servings field to use as the base
	const baseServings = $derived.by(() => {
		if (!recipe.servings) return 1
		const match = String(recipe.servings).match(/\d+(?:\.\d+)?/)
		return match ? parseFloat(match[0]) : 1
	})

	// Scaling factor for the ingredients (multiplier: 1 = original recipe)
	let scale = $state(1)

	let convertedIngredients = $state([])

	// Ingredients the server already converted to the viewer's units. Used once, on the
	// first conversion, if the system and ingredient text still match; switching units,
	// editing or changing a match afterwards goes through the conversion API.
	/** @type {{ system: string, source: string, ingredients: Object[] } | null} */
	let preconverted = untrack(() => data.initialIngredients ?? null)

	let recipeFeedback = $state('')

	let selectedSystem = $state(null)

	let mainPhoto = $state()

	let otherPhotos = $state([])

	let loadingIngredients = $state(true)
	let cleaningNutrition = $state(false)

	// Toggle for showing original vs summarized directions
	let showOriginalDirections = $state(false)

	let viewOnly = $derived(recipe.userId !== viewUser.userId)

	// Edit in place: while on, tapping a section opens its text for editing
	let editing = $state(false)

	/**
	 * Save some of the recipe's text fields and show the saved values.
	 * @param {Record<string, string>} values
	 * @returns {Promise<boolean>}
	 */
	async function saveFields(values) {
		const result = await patchRecipe(recipe.uid, values)
		if (!result.success) {
			recipeFeedback = get(t)(result.code || 'recipe.msg.updateFail')
			return false
		}
		Object.assign(recipe, result.data?.recipe ?? values)
		return true
	}

	let askAIOpen = $state(false)

	/**
	 * Save the AI's changes to this recipe.
	 * @param {import('$lib/utils/recipeEdit').RecipeText} changes
	 * @returns {Promise<boolean>}
	 */
	async function updateFromAI(changes) {
		const saved = await saveFields(changes)
		if (saved) recipeFeedback = get(t)('recipeAi.msg.updated')
		return saved
	}

	/**
	 * Save the recipe with the AI's changes as a new private recipe, and open it.
	 * @param {import('$lib/utils/recipeEdit').RecipeText} changes
	 * @returns {Promise<boolean>}
	 */
	async function createFromAI(changes) {
		const { source, source_url, image_url } = recipe
		const formData = new FormData()
		formData.append(
			'recipe',
			JSON.stringify({
				...pickRecipeText(recipe),
				...changes,
				source,
				source_url,
				image_url,
				is_public: false
			})
		)
		const result = await createRecipe(formData)
		if (!result.success || !result.data?.uid) return false
		editing = false
		await goto(`/recipe/${result.data.uid}/view/`)
		return true
	}

	/**
	 * An AI cleanup action for an inline editor, using the same endpoint as the full editor.
	 *
	 * @param {Parameters<typeof cleanupRecipeText>[0]} options
	 * @param {(data: any) => string | undefined} read - Gets the new text from the response
	 */
	async function runCleanup(options, read) {
		const result = await cleanupRecipeText({
			userUnits: viewUser.units,
			language: viewUser.language,
			...options
		})
		const text = result.success ? read(result.data) : ''
		return text
			? { text }
			: { error: result.error, code: result.code || (result.error ? null : 'recipeAi.msg.failed') }
	}

	// AI actions offered in the inline editors, by field
	const inlineAI = $derived(
		aiEnabled
			? {
					ingredients: {
						label: $t('recipeForm.cleanIngredients'),
						busyLabel: $t('recipeForm.cleaning'),
						originalKey: recipe.ingredients_original ? undefined : 'ingredients_original',
						run: (/** @type {string} */ text) =>
							runCleanup({ type: 'ingredients', content: text }, (data) =>
								data.ingredients?.join('\n')
							)
					},
					directions: {
						label: $t('recipeForm.summarizeDirections'),
						busyLabel: $t('recipeForm.summarizing'),
						originalKey: recipe.directions_original ? undefined : 'directions_original',
						run: (/** @type {string} */ text) =>
							runCleanup(
								{ type: 'directions', content: text, ingredients: recipe.ingredients || '' },
								(data) => data.instructions?.join('\n\n')
							)
					},
					notes: {
						label: $t('recipeForm.addTips'),
						busyLabel: $t('recipeForm.addingTips'),
						allowEmpty: true,
						run: (/** @type {string} */ text) =>
							runCleanup(
								{
									type: 'suggestions',
									content: `Recipe: ${recipe.name || ''}\n\nIngredients:\n${recipe.ingredients || ''}\n\nDirections:\n${stripIngredientMarkers(recipe.directions) || ''}`
								},
								(data) => data.text && [text.trimEnd(), data.text].filter(Boolean).join('\n\n')
							)
					},
					nutritional_info: {
						label: $t('recipeForm.cleanNutrition'),
						busyLabel: $t('recipeForm.cleaning'),
						run: (/** @type {string} */ text) =>
							runCleanup({ type: 'nutrition', content: text }, (data) => data.text)
					}
				}
			: null
	)

	// Callback functions to update the state
	function handleScaleChange(newScale) {
		console.log('Scale updated to', newScale)
		scale = newScale
	}

	function handleSelectedSystemChange(newSystem) {
		console.log('Selected system updated to', newSystem)
		selectedSystem = newSystem
	}

	$effect(() => {
		if (recipe && recipe.photos && recipe.photos.length > 0) {
			const selectedMainPhoto =
				recipe.photos.find((photo) => photo.isMain) ||
				recipe.photos.find((photo) => !photo.isMain && photo.url === null) ||
				recipe.photos.find((photo) => !photo.isMain)

			mainPhoto = selectedMainPhoto
			otherPhotos = recipe.photos.filter((photo) => photo.id !== selectedMainPhoto?.id)
		} else {
			mainPhoto = null
			otherPhotos = []
		}
	})

	$effect(() => {
		if (!selectedSystem && viewUser?.units) {
			selectedSystem = viewUser.units
		}
	})

	// Function to handle the API fetch
	async function handleIngAPIFetch(measurementSystem, selectedSystem) {
		loadingIngredients = true
		try {
			const response = await fetch(`/api/ingredients`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					ingredients: ingredientsArray,
					fromSystem: measurementSystem.system,
					toSystem: selectedSystem,
					skipSmallUnits: viewUser.skipSmallUnits,
					language: viewUser.language,
					recipeUid: recipe.uid
				})
			})

			if (response.ok) {
				const data = await response.json()
				convertedIngredients = data // Update convertedIngredients with the fetched data
				loadingIngredients = false
			} else {
				console.error('API request failed:', response.statusText)
			}
		} catch (error) {
			console.error('Error:', error)
		}
	}

	let ingredients = $derived(recipe.ingredients ? recipe.ingredients.split('\n') : [])
	let ingredientsArray = $derived(ingredientProcess(ingredients, viewUser.language))
	let measurementSystem = $derived(determineSystem(ingredientsArray))
	// Use original directions if toggle is on and original exists, otherwise use summarized
	let activeDirections = $derived(
		showOriginalDirections && recipe.directions_original
			? recipe.directions_original
			: recipe.directions
	)
	let directionLines = $derived(activeDirections ? activeDirections.split('\n') : [])
	let notesLines = $derived(recipe.notes ? recipe.notes.split('\n') : [])

	let scaledServings = $derived(
		recipe.servings ? scaleNumbersInString(recipe.servings, scale) : null
	)

	let sanitizedDirections = $state([])
	let sanitizedNotes = $state([])
	let sanitizedIngredients = $state([])

	let isMounted = $state(false)

	onMount(async () => {
		isMounted = true
		if (showSimilarStrip) {
			try {
				const res = await fetch(`/api/recipe/${recipe.uid}/similar?limit=6`)
				if (res.ok) {
					const body = await res.json()
					similarRecipes = body.results ?? []
				}
			} catch (err) {
				console.error('Failed to load similar recipes:', err)
			}
		}
	})

	function updateLogs(newLog, response) {
		const tFn = get(t)
		if (response.success) {
			recipeFeedback = tFn('recipe.msg.cooked')
		} else {
			recipeFeedback = tFn('recipe.msg.cookedFail')
		}
		logs = [...logs, newLog]
		logs = sortByDate(logs, 'cooked', 'desc')
	}

	function favRecipe(success) {
		const tFn = get(t)
		if (success) {
			recipe.on_favorites = !recipe.on_favorites
			recipe.on_favorites
				? (recipeFeedback = tFn('recipe.msg.favourited'))
				: (recipeFeedback = tFn('recipe.msg.unfavourited'))
		} else {
			recipeFeedback = tFn('recipe.msg.favouriteFail')
		}
	}

	function pubRecipe(success) {
		const tFn = get(t)
		if (success) {
			recipe.is_public = !recipe.is_public
			recipe.is_public
				? (recipeFeedback = tFn('recipe.msg.madePublic'))
				: (recipeFeedback = tFn('recipe.msg.madePrivate'))
		} else {
			recipeFeedback = tFn('recipe.msg.visibilityFail')
		}
	}

	async function handleLogUpdated(logId, note, scale) {
		const tFn = get(t)
		const numericScale = Number(scale) || 1
		try {
			const response = await fetch(`/api/log/${logId}`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ note, scale: numericScale })
			})
			if (response.ok) {
				logs = logs.map((log) => (log.id === logId ? { ...log, note, scale: numericScale } : log))
				recipeFeedback = tFn('recipe.msg.logUpdated')
			} else {
				recipeFeedback = tFn('recipe.msg.logUpdateFail')
			}
		} catch (err) {
			console.error('Error updating cooking log:', err)
			recipeFeedback = tFn('recipe.msg.logUpdateFail')
		}
	}

	async function handleLogDeleted(logId) {
		const tFn = get(t)
		try {
			const response = await fetch(`/api/log/${logId}`, {
				method: 'DELETE'
			})
			if (response.ok) {
				logs = logs.filter((log) => log.id !== logId)
				recipeFeedback = tFn('recipe.msg.logDeleted')
			} else {
				recipeFeedback = tFn('recipe.msg.logDeleteFail')
			}
		} catch (err) {
			console.error('Error deleting cooking log:', err)
			recipeFeedback = tFn('recipe.msg.logDeleteFail')
		}
	}

	function handleRecipeRatingChanged(newRating) {
		recipeRatingChange(newRating, recipe.uid)
		recipe.rating = newRating
	}

	async function handleSetMainPhoto(photoId) {
		recipe.photos = recipe.photos.map((photo) => ({
			...photo,
			isMain: photo.id === photoId
		}))
		const photosWithFileType = recipe.photos.filter((p) => p.fileType)
		const success = await updatePhotos(photosWithFileType)
		if (!success) {
			console.error('Failed to set the main photo.')
		}
	}

	async function handleCleanNutritionInView() {
		if (viewOnly || !recipe?.nutritional_info?.trim()) return

		cleaningNutrition = true
		try {
			const response = await fetch('/api/recipe/cleanup', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					type: 'nutrition',
					content: recipe.nutritional_info,
					language: viewUser.language
				})
			})

			if (!response.ok) {
				throw new Error('Nutrition cleanup failed')
			}

			const data = await response.json()
			if (typeof data.text === 'string' && data.text.trim()) {
				recipe.nutritional_info = data.text
				const tFn = get(t)
				recipeFeedback =
					data.source === 'fallback'
						? tFn('recipe.msg.nutritionCleanedLocal')
						: tFn('recipe.msg.nutritionCleaned')
			} else {
				recipeFeedback = get(t)('recipe.msg.nutritionNoChanges')
			}
		} catch (error) {
			console.error('Nutrition cleanup failed:', error)
			recipeFeedback = get(t)('recipe.msg.nutritionCleanFail')
		} finally {
			cleaningNutrition = false
		}
	}

	// Token for the latest ingredient conversion; older async results are ignored
	let latestInvocation = null

	const sanitizeContent = async () => {
		const currentInvocation = {}
		latestInvocation = currentInvocation
		// Read before any await so the calling $effect reruns when either changes
		const directionsToRender = directionLines
		const notesToRender = notesLines

		const directionsResult = await Promise.all(
			parseRecipeText(
				directionsToRender,
				selectedSystem,
				measurementSystem.system,
				convertedIngredients,
				viewUser.language,
				// Amount markers ({onion}) follow the scaler and the user's unit symbol setting
				{ scale, useSymbol: !!viewUser.ingSymbol }
			).map((direction) => getSanitizedHTML(direction))
		)

		const notesResult = await Promise.all(
			parseRecipeText(
				notesToRender,
				selectedSystem,
				measurementSystem.system,
				null,
				viewUser.language
			).map((note) => getSanitizedHTML(note))
		)

		if (currentInvocation !== latestInvocation) return // Ignore results if this isn't the latest invocation
		sanitizedDirections = directionsResult
		sanitizedNotes = notesResult

		const tempIngredientsResult = await Promise.all(
			convertedIngredients.map(async (ingredient) => {
				return {
					...ingredient,
					ingredient: await getSanitizedHTML(ingredient.ingredient)
				}
			})
		)

		if (currentInvocation !== latestInvocation) return // Ignore results if this isn't the latest invocation
		sanitizedIngredients = tempIngredientsResult
		isLoading = false
	}

	$effect(() => {
		if (isMounted && selectedSystem && convertedIngredients) {
			sanitizeContent()
		}
	})

	$effect(() => {
		if (!isMounted || !selectedSystem) return

		const initial = preconverted
		preconverted = null
		if (selectedSystem === measurementSystem.system) {
			convertedIngredients = ingredientsArray.map((ing) =>
				normalizeIngredient(ing, {}, viewUser.language)
			)
			loadingIngredients = false
		} else if (
			initial?.system === selectedSystem &&
			initial.source === (untrack(() => recipe.ingredients) ?? '')
		) {
			convertedIngredients = initial.ingredients
			loadingIngredients = false
		} else {
			handleIngAPIFetch(measurementSystem, selectedSystem)
		}
	})

	// Prevent Screen from Sleeping
	// Record the view for the command palette's "Recently viewed" (reruns per recipe)
	$effect(() => {
		rememberRecipe(data.user?.userId ?? data.viewUser?.userId, data.recipe)
	})

	onMount(() => {
		setupWakeLock()
	})

	onDestroy(() => {
		cleanupWakeLock()
	})
</script>

{#snippet nutrition()}
	<InlineEdit
		{editing}
		empty={!recipe.nutritional_info?.trim()}
		addLabel={$t('recipe.addField', { field: $t('recipeForm.nutritionalInfo') })}
		fields={[
			{
				key: 'nutritional_info',
				label: $t('recipeForm.nutritionalInfo'),
				value: recipe.nutritional_info,
				ai: inlineAI?.nutritional_info,
				multiline: true,
				rows: 5
			}
		]}
		onSave={saveFields}>
		<RecipeViewNutrition
			nutritionalInfo={recipe.nutritional_info}
			{scale}
			language={viewUser.language}
			recipeUid={recipe.uid}
			showCleanupAction={!viewOnly && aiEnabled}
			cleanupInProgress={cleaningNutrition}
			onCleanup={viewOnly ? null : handleCleanNutritionInView} />
	</InlineEdit>
{/snippet}

{#if viewOnly}
	<div class="mb-4">
		<h3 class="text-2xl font-semibold">
			{$t('recipe.usersRecipe', { username: recUser.username })}
		</h3>
	</div>
{/if}
<FeedbackMessage message={recipeFeedback} />
<div class="flex flex-wrap justify-between gap-1 my-4 w-full md:gap-2 md:justify-end">
	<RecipeViewButtons
		{recipe}
		{updateLogs}
		{favRecipe}
		{pubRecipe}
		{logs}
		{viewOnly}
		{scale}
		{baseServings}
		viewerUserId={viewUser?.userId}
		{editing}
		onToggleEdit={viewOnly ? null : () => (editing = !editing)}
		onRestoreScale={handleScaleChange}
		onLogUpdated={viewOnly ? undefined : handleLogUpdated}
		onLogDeleted={viewOnly ? undefined : handleLogDeleted} />
</div>

{#if editing}
	<div
		class="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 rounded-box bg-base-200 px-4 py-2 my-2">
		<InfoText>{$t('recipe.editingHint')}</InfoText>
		<div class="flex gap-2">
			{#if aiEnabled}
				<Button size="sm" style="soft" onclick={() => (askAIOpen = true)}>
					<Bolt width="16px" height="16px" />
					{$t('recipeAi.open')}
				</Button>
			{/if}
			<a href="/recipe/{recipe.uid}/edit" class="btn btn-ghost btn-sm">{$t('recipe.fullEditor')}</a>
			<Button size="sm" onclick={() => (editing = false)}>{$t('recipe.doneEditing')}</Button>
		</div>
	</div>
{/if}

{#if aiEnabled && !viewOnly}
	<RecipeAIDialog
		bind:isOpen={askAIOpen}
		{recipe}
		onUpdate={updateFromAI}
		onSaveAsNew={createFromAI} />
{/if}

{#if isLoading}
	<div class="flex justify-center items-center p-8">
		<span class="loading loading-spinner loading-lg text-primary"></span>
		<span class="ml-4 text-lg">{$t('recipe.loadingDirections')}</span>
	</div>
{:else}
	<!-- Row 1: Image + About Card -->
	<div class="flex flex-col md:flex-row gap-4 my-4">
		{#if mainPhoto}
			<div class="w-full md:w-1/3">
				<RecipeViewCover {mainPhoto} {recipe} />
			</div>
		{/if}
		<div class="w-full {mainPhoto ? 'md:w-2/3' : ''}">
			<RecipeViewAbout
				{recipe}
				{scaledServings}
				canRate={!viewMode}
				{editing}
				onSaveFields={saveFields}
				recipeRatingChanged={handleRecipeRatingChanged} />
		</div>
	</div>

	<!-- Row 2: Ingredients + Description/Directions -->
	<div class="flex flex-col md:flex-row gap-4 my-4">
		<div class="w-full md:w-1/3">
			{#if !loadingIngredients}
				<InlineEdit
					{editing}
					empty={!recipe.ingredients?.trim()}
					addLabel={$t('recipe.addField', { field: $t('recipeForm.ingredients') })}
					fields={[
						{
							key: 'ingredients',
							label: $t('recipeForm.ingredients'),
							value: recipe.ingredients,
							ai: inlineAI?.ingredients,
							multiline: true,
							rows: 12,
							placeholder: $t('recipeForm.ingredientsPlaceholder')
						}
					]}
					onSave={saveFields}>
					<RecipeViewIngs
						{ingredients}
						recipeUid={recipe.uid}
						{sanitizedIngredients}
						{scale}
						{baseServings}
						user={viewUser}
						{measurementSystem}
						{selectedSystem}
						onScaleChange={handleScaleChange}
						onSelectedSystemChange={handleSelectedSystemChange}
						onMatchesChanged={() => handleIngAPIFetch(measurementSystem, selectedSystem)} />
				</InlineEdit>
				<InlineEdit
					{editing}
					empty={!recipe.equipment?.trim()}
					addLabel={$t('recipe.addField', { field: $t('recipeForm.equipment') })}
					fields={[
						{
							key: 'equipment',
							label: $t('recipeForm.equipment'),
							value: recipe.equipment,
							multiline: true,
							rows: 4,
							placeholder: $t('recipeForm.equipmentPlaceholder')
						}
					]}
					onSave={saveFields}>
					<RecipeViewEquipment equipment={recipe.equipment} />
				</InlineEdit>
				{#if viewUser?.displayNutrition ?? true}
					<div class="hidden md:block">
						{@render nutrition()}
					</div>
				{/if}
			{:else}
				<div class="flex justify-center items-center p-8">
					<span class="loading loading-spinner loading-md text-primary"></span>
					<span class="ml-4">{$t('recipe.loadingIngredients')}</span>
				</div>
			{/if}
		</div>

		<div class="w-full md:w-2/3">
			<InlineEdit
				{editing}
				empty={!recipe.description?.trim()}
				addLabel={$t('recipe.addField', { field: $t('recipeForm.description') })}
				fields={[
					{
						key: 'description',
						label: $t('recipeForm.description'),
						value: recipe.description,
						multiline: true,
						rows: 5,
						markdown: true,
						placeholder: $t('recipeForm.descriptionPlaceholder')
					}
				]}
				onSave={saveFields}>
				<RecipeViewDesc {recipe} open={showNotesDescription || editing} />
			</InlineEdit>
			{#if recipe.directions_original}
				<div class="flex items-center gap-2 mt-6 mb-2">
					<span class="text-sm">{$t('recipe.summarized')}</span>
					<Toggle bind:checked={showOriginalDirections} size="sm" />
					<span class="text-sm">{$t('recipe.original')}</span>
				</div>
			{/if}
			<InlineEdit
				{editing}
				empty={!recipe.directions?.trim()}
				addLabel={$t('recipe.addField', { field: $t('recipeForm.directions') })}
				fields={[
					{
						key: 'directions',
						label: $t('recipeForm.directions'),
						value: recipe.directions,
						ai: inlineAI?.directions,
						multiline: true,
						rows: 14,
						markdown: true,
						placeholder: $t('recipeForm.directionsPlaceholder')
					}
				]}
				onSave={saveFields}>
				<RecipeViewDirections
					{directionLines}
					{sanitizedDirections}
					{loadingIngredients}
					ingredients={convertedIngredients}
					{scale}
					system={selectedSystem}
					useSymbol={!!viewUser.ingSymbol}
					lang={viewUser.language} />
			</InlineEdit>
			<InlineEdit
				{editing}
				empty={!recipe.notes?.trim()}
				addLabel={$t('recipe.addField', { field: $t('recipeForm.notes') })}
				fields={[
					{
						key: 'notes',
						label: $t('recipeForm.notes'),
						value: recipe.notes,
						ai: inlineAI?.notes,
						multiline: true,
						rows: 5,
						markdown: true,
						placeholder: $t('recipeForm.notesPlaceholder')
					}
				]}
				onSave={saveFields}>
				<RecipeViewNotes
					{notesLines}
					{sanitizedNotes}
					logs={viewOnly ? [] : logs}
					open={showNotesDescription || editing} />
			</InlineEdit>
		</div>
	</div>

	{#if viewUser?.displayNutrition ?? true}
		<div class="md:hidden">
			{@render nutrition()}
		</div>
	{/if}
{/if}

<RecipeViewOtherPhotos
	{otherPhotos}
	recipeName={recipe.name}
	onSetMainPhoto={handleSetMainPhoto}
	{viewOnly} />

{#if showSimilarStrip && similarRecipes.length > 0}
	<div class="mt-8">
		<h3 class="text-lg font-semibold mb-3">{$t('recipe.similarRecipes')}</h3>
		<Carousel>
			{#each similarRecipes as r (r.uid)}
				<CarouselItem>
					<RecipePhotoCard recipe={r} />
				</CarouselItem>
			{/each}
		</Carousel>
	</div>
{/if}
