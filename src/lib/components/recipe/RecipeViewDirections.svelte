<script>
	import { t } from '$lib/stores/locale.js'
	import { formatIngredientAmount, normalizeScale } from '$lib/utils/ingredientAmount'

	/** @type {{directionLines?: any, sanitizedDirections?: any, loadingIngredients?: boolean, ingredients?: any[], scale?: number, system?: string|null, useSymbol?: boolean, lang?: string}} */
	let {
		directionLines = [],
		sanitizedDirections = [],
		loadingIngredients = false,
		ingredients = [],
		scale = 1,
		system = null,
		useSymbol = false,
		lang = 'eng'
	} = $props()

	/** @type {HTMLDivElement|undefined} */
	let container = $state()

	/**
	 * The open amount pop-up: under the ingredient link that opened it.
	 * @type {{ link: HTMLElement, idxs: number[], top: number, left: number } | null}
	 */
	let popup = $state(null)

	const POPUP_WIDTH = 256

	// The amounts of the linked ingredients, as the ingredient list shows them (scaled, converted)
	const popupLines = $derived(
		(popup?.idxs ?? [])
			.map((idx) => ingredients[idx])
			.filter(Boolean)
			.map((ing) => ({
				amount: formatIngredientAmount(ing, {
					scale: normalizeScale(scale),
					system,
					useSymbol,
					lang
				}),
				name: ing.ingredient ?? '',
				// No amount ("salt, to taste"): the line as written says more than the name
				original: ing.originalString ?? ''
			}))
	)

	/**
	 * Open the pop-up for an ingredient link (directions link ingredient names with
	 * `data-ing="2,5"`, see `ingredientMatcher.js`), or close it if it's already open for it.
	 *
	 * @param {HTMLElement} link
	 */
	function toggle(link) {
		if (popup?.link === link) {
			popup = null
			return
		}
		const idxs = (link.dataset.ing ?? '')
			.split(',')
			.map(Number)
			.filter((idx) => ingredients[idx])
		if (!idxs.length || !container) return
		const linkBox = link.getBoundingClientRect()
		const box = container.getBoundingClientRect()
		const maxLeft = Math.max(0, box.width - POPUP_WIDTH)
		popup = {
			link,
			idxs,
			top: linkBox.bottom - box.top + 4,
			left: Math.min(Math.max(0, linkBox.left - box.left), maxLeft)
		}
	}

	/**
	 * The ingredient link an event happened on, if any.
	 *
	 * @param {Event} event
	 * @returns {HTMLElement|null}
	 */
	const linkFor = (event) =>
		event.target instanceof Element
			? /** @type {HTMLElement|null} */ (event.target.closest('.ing-link[data-ing]'))
			: null

	/** @param {MouseEvent} event */
	function handleClick(event) {
		const link = linkFor(event)
		if (link) toggle(link)
	}

	/** @param {KeyboardEvent} event */
	function handleKeydown(event) {
		const link = linkFor(event)
		if (link && (event.key === 'Enter' || event.key === ' ')) {
			event.preventDefault()
			toggle(link)
		}
	}

	/**
	 * Close on a click outside the links and the pop-up.
	 *
	 * @param {MouseEvent} event
	 */
	function handleWindowClick(event) {
		if (!popup || !(event.target instanceof Element)) return
		if (event.target.closest('.ing-link[data-ing], [data-ing-popup]')) return
		popup = null
	}

	/** @param {KeyboardEvent} event */
	function handleWindowKeydown(event) {
		if (popup && event.key === 'Escape') {
			popup.link.focus()
			popup = null
		}
	}

	// New directions (rescaled, switched units, edited) replace the link that opened it
	$effect(() => {
		void sanitizedDirections
		popup = null
	})
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

{#if directionLines.length > 0}
	<!-- Clicks and keys reach the ingredient links inside the rendered HTML -->
	<div
		class="prose max-w-none mt-6 relative"
		bind:this={container}
		onclick={handleClick}
		onkeydown={handleKeydown}>
		<h3>{$t('recipeView.directions')}</h3>

		{#if loadingIngredients}
			<!-- Show skeleton while ingredients are loading (needed for ingredient matching) -->
			<div class="space-y-3">
				{#each directionLines as _, i (i)}
					<div class="skeleton h-4 w-full"></div>
					<div class="skeleton h-4 w-3/4"></div>
				{/each}
			</div>
		{:else}
			{#each sanitizedDirections as parsedDirection, i (i)}
				<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised with getSanitizedHTML -->
				<p>{@html parsedDirection}</p>
			{/each}
		{/if}

		{#if popup && popupLines.length}
			<div
				data-ing-popup
				role="status"
				class="not-prose absolute z-20 rounded-box border border-base-300 bg-base-100 px-3 py-2 text-sm shadow-lg"
				style:top="{popup.top}px"
				style:left="{popup.left}px"
				style:max-width="{POPUP_WIDTH}px">
				<ul class="space-y-1">
					{#each popupLines as line, i (i)}
						<li>
							{#if line.amount}
								<b class="text-primary whitespace-nowrap">{line.amount}</b>
								{line.name}
							{:else}
								{line.original || line.name}
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
{/if}
