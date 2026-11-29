<script>
	let count = $state(0)
	let rows = $state(['alpha', 'beta'])
</script>

<div testId="root" style="padding: 20px; display: flex; flex-direction: column; gap: 8px">
	<text>count {count}</text>
	<button testId="inc" onclick={() => count++}>+</button>
	<button testId="drop" onclick={() => (rows = rows.filter((row) => row !== 'beta'))}>drop beta</button>
	{#each rows as row (row)}
		<div class="row" testId="row-{row}"><text>{row}</text></div>
	{/each}
	{#if count >= 3}
		<text>{count} clicks — the {'{#if}'} branch is live</text>
	{/if}
</div>

<style>
	.row {
		flex-direction: row;
		gap: 4px;
	}
	.row:hover {
		background-color: #333333;
	}
</style>
