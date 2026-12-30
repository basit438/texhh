# PC Builder override

Applies to `/pc-builder` and PC component cards/badges.

## Job

Guide a customer from an empty build to a compatible cart without requiring expert memory. This is TechChasers’ product differentiator and should feel more purposeful than the marketing pages.

## Structure

- H1 `Build a PC`, progress, subtotal and Review build. Review opens a summary dialog on all screens.
- Desktop: step navigation above a sticky 3D cutaway and a list of options for the active part.
- Mobile: horizontally scrollable steps, cutaway above the component list, and a fixed bottom summary bar.
- The cutaway is illustrative, not a product rendering or physical fit check. Support drag, keyboard rotation, picking, exploded view and reset. If WebGL is unavailable, the step buttons and parts list still work.
- Show the model, price, stock state, side-by-side specification labels and values, and a select/remove action. Use specifications instead of unverified product photos.
- Build Summary lists every part slot, subtotal, compatibility result, and `Add build to cart`.

## Compatibility language

- Compatible: `No conflicts detected so far`.
- Warning: explain the uncertain or recommended condition and allow progress only when current business rules permit it.
- Blocking issue: name both conflicting parts and the property that conflicts; link back to the earliest part that can resolve it.
- Compatibility is text plus icon/color, never color alone.

## States

- Empty step: explain that no parts are available and let the user continue to other steps.
- Loading: keep step navigation and Build Summary stable.
- Partial build: preserve selections while moving between steps or sorting.
- Add disabled: state `Select at least one part` or `Resolve compatibility issues` beside the action.
- Add success: `Build added to cart` and show number of component lines added.

## Acceptance

- The customer always knows the active step, selected parts, subtotal, and compatibility result.
- Keyboard users can select a component without relying on a card-level `role=button` when nested controls exist.
- No “atelier,” “compose,” numbered editorial marks, or decorative stagger.
- A 375px viewport never hides the active step or final action behind the browser safe area.
