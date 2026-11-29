<script>
	let count = $state(0)
	let doubled = $derived(count * 2)
</script>

<div
	testId="root"
	style="padding: 24px; display: flex; flex-direction: column; gap: 12px; align-items: flex-start"
>
	<text style="font-size: 20px; font-weight: bold">GPUIX + Svelte</text>
	<text testId="count">count {count} — doubled {doubled}</text>
	<button
		testId="inc"
		onclick={() => count++}
		style="padding: 8px 16px; background-color: #2d2d30; color: #ededed; border-radius: 6px"
	>
		<text>+</text>
	</button>
</div>
