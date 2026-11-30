<script>
	import { getSanitizedHTML } from '$lib/utils/render'
	import CollapseSection from '$lib/components/ui/CollapseSection.svelte'
	import { t } from '$lib/stores/locale.js'

	/** @type {{recipe: any, open?: boolean}} */
	let { recipe, open = false } = $props()

	let descriptionLines = []
	let sanitisedDescription = $state([])

	const loadSanitizedDescription = async () => {
		if (recipe.description) {
			descriptionLines = recipe.description.split('\n')
			// Use Promise.all to await multiple asynchronous operations
			sanitisedDescription = await Promise.all(
				descriptionLines.map((direction) => getSanitizedHTML(direction))
			)
		}
	}

	$effect(() => {
		if (recipe.description) {
			loadSanitizedDescription()
		} else {
			sanitisedDescription = []
		}
	})
</script>

{#if sanitisedDescription.length > 0}
	<CollapseSection title={$t('recipeView.description')} className="mt-2" {open}>
		<div class="prose max-w-none">
			{#each sanitisedDescription as parsedDescription, i (i)}
				<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised with getSanitizedHTML -->
				<p>{@html parsedDescription}</p>
			{/each}
		</div>
	</CollapseSection>
{/if}
