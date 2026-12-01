<div testId="shadow-root" style="display: flex; flex-direction: column; gap: 8px">
	<div testId="shadow-single" style="box-shadow: 0 4px 12px #00000033"></div>
	<div testId="shadow-list" style="box-shadow: 0 0 0 2px #ff0000, 0 8px 16px #00000055"></div>
	<div testId="shadow-inset" style="box-shadow: inset 0 2px 4px #00000044"></div>
	<div
		testId="shadow-var"
		class="sh"
	></div>
	<div testId="bg-gradient" style="background: linear-gradient(90deg, #7c3aed 0, #06b6d4 1)"></div>
</div>

<style>
	.sh {
		--blur: 8px;
		box-shadow: 0 2px var(--blur) #00000066;
	}
</style>
