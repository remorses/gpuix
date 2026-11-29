/**
 * The event names Svelte emits are HTML's lowercase ones; GPUI reports camelCase
 * types. Native has no fixed table any more: any `on`+uppercase prop is a handler,
 * so the known GPUI element events are listed here once, in the same order the
 * Rust side documents them.
 */

/** Every element event native reports, camelCase as the payloads name them. */
export const GPUI_EVENTS: readonly string[] = [
	'click',
	'auxClick',
	'mouseDown',
	'mouseUp',
	'mouseEnter',
	'mouseLeave',
	'mouseMove',
	'mouseDownOutside',
	'keyDown',
	'keyUp',
	'focus',
	'blur',
	'scroll',
	'layout',
	'scrollChange',
	'fileDrop',
	'change',
	'submit',
	'toggleFile',
	'showMore',
	'lineClick',
	'linkClick',
	'visibleRange',
	'highlight',
	'motionComplete'
];

/** Not element events: they arrive on the id handed to `setWindowKeyEvents` (see `on_window_key`). */
export const WINDOW_KEY_EVENTS: Partial<Record<string, 'windowKeyDown' | 'windowKeyUp'>> = {
	keydown: 'windowKeyDown',
	keyup: 'windowKeyUp'
};

const BY_LOWERCASE = new Map(GPUI_EVENTS.map((name) => [name.toLowerCase(), name]));

/** The GPUI spelling of an event name as Svelte spells it (`mouseenter`), or null if GPUI has no such event. */
export function to_gpui_event(type: string): string | null {
	return BY_LOWERCASE.get(type.toLowerCase()) ?? null;
}
