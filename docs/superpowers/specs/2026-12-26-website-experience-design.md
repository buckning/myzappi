# MyZappi website experience refresh

## Design proposal

Make the first screen answer two questions. What is my home doing with energy, and can I control my devices right now? Use a cool neutral background, deep blue for actions, and restrained green and amber for energy and status. Give the power readings large, stable numerals and keep units attached to their values. Use a single type scale, consistent spacing, and a common icon style across the site.

The recommended **Energy overview** layout puts the home readings beside the first device on desktop. On phones, keep the overview compact and put the first device action immediately after it. The **Device first** layout gives priority to device controls and condenses energy to a strip. It is worth testing with people who open MyZappi mainly to change charge mode. Both designs use the same content and interaction rules.

## Current experience

- The signed-in page stacks energy overview, daily history on Zappi accounts, devices, schedules, automations, tariffs, and help in one scroll. The fixed header carries cost or credit and logout. [Signed-in page](../../../site/myzappi/src/app/logged-in-content/logged-in-content.component.html) · [Header](../../../site/myzappi/src/app/floating-header/floating-header.component.html)
- The four household readings start at zero and refresh about every 15 seconds. The app has no visible freshness signal for them. Zappi immediately selects the requested mode, while subsequent device reads may still report the previous mode. [Energy overview](../../../site/myzappi/src/app/energy-stats-panel/energy-stats-panel.component.ts) · [Zappi card](../../../site/myzappi/src/app/zappi-panel/zappi-panel.component.ts)
- The welcome screen leads with an image-based Amazon sign-in control and an embedded video that still consumes 450px of width on phones. Alexa examples in the signed-in app rotate every five seconds. [Welcome](../../../site/myzappi/src/app/logged-out-content/logged-out-content.component.html) · [Welcome styles](../../../site/myzappi/src/app/logged-out-content/logged-out-content.component.css) · [Alexa tips](../../../site/myzappi/src/app/quote-carousel/quote-carousel.component.ts)

## 1. Dashboard and navigation

Use section links for Overview, Devices, Plans, and Settings. On a wide screen, show current energy and the first device side by side. At phone widths, reflow to one column with a compact two-by-two grid of readings and full-width device cards. Place the daily chart below the first device. Plans groups schedules and automations. Settings houses tariffs, device registration and unregister, while the cost or credit sits with energy when tariffs are configured. Use the existing schedule time and recurrence in any overview preview. A “Next run” label depends on correctly handling active schedules and time zones.

Begin with in-page navigation and the current Angular components. Define color, spacing, typography, and status tokens and apply them consistently to Material and custom controls. Use the installed Angular and Material versions and the existing lazy-loaded Chart.js chart. Confirm lifecycle teardown before introducing navigation that destroys and recreates polling components.

Show an initial loading state and distinguish a measured zero from missing data. Record the last successful household reading and keep the last values on a failed refresh with a stale label. A browser receipt timestamp can support “Last read.” A claim about the age of the device sample needs a source timestamp. Keep each device’s freshness distinct, since their updates do not all follow the same cadence.

### Daily energy and cost

Place one **Daily energy** section below the opening overview and first device on Zappi accounts. Move the amount from the header into this section. Use a shared date control with previous and next day and direct date selection. Give the chart most of the width on desktop and place the cost summary beside it. On phones, place the summary directly above the chart. Today’s view shows readings and estimated cost so far. Keep the same chart bounds on date changes, with a short fade when motion is enabled.

Plot grid import, grid export, and solar used on site together on one timeline and one kW scale. Use solid navy, teal, and orange lines with a prominent zero baseline. Fill each series to zero with an opaque tint drawn behind the darker outlines. Keep export below zero and use small dots for isolated readings. Leave gaps where readings are missing. Put each series’ recorded kWh total in an accessible legend button that shows or hides its trace and lets the plot rescale. [Tesla Energy Data](https://www.tesla.com/support/energy/powerwall/mobile-app/energy-data?poe=solarpanels) · [Enphase energy graphs](https://support.enphase.com/s/article/how-to-monitor-energy-data-in-the-enphase-app)

Show estimated net cost or credit using the returned currency, with import cost and export credit as the breakdown. Current configured tariffs also apply when viewing past days. Any estimated solar savings belong outside the net total. Show tariff setup when rates are missing and leave the chart available. If the readings are empty, show that cost is unavailable. Reserve a zero balance for a day with readings and a zero net result.

Send the same selected `date` and `zoneId` to the existing history and cost endpoints. Replace the header fetch with the selected-day cost request, share one date state, and discard late responses for superseded selections. Keep chart and cost loading/error states independent. Verify that both views cover the same local day around midnight and daylight-saving transitions. [Energy endpoints](../../../api/src/main/java/com/amcglynn/myzappi/api/rest/controller/EnergyController.java) · [Net cost calculation](../../../core/src/main/java/com/amcglynn/myzappi/core/model/DayCost.java)

## 2. Device feedback and motion

Give Devices a switcher and a focused card for the selected device. Each card opens with the primary reading, supporting context, and the last successful read. Zappi puts its four charge modes next to its charge rate and session energy. Libbi puts battery charge level first, with charge-from-grid, charge target, and battery-state scheduling for users who have linked their myenergi account. Eddi shows power diverted and session energy. Show the active heater when reported, and offer supported scheduled mode changes and boosts through Plans. Offer help for linking a myenergi account where it unlocks an action.

Start with Zappi. On press, acknowledge the action immediately and show “Waiting for Zappi” next to the requested mode. Keep the last reported mode visible until a fresh device read matches the request. A successful write is an acknowledgement. If the write fails, show a local error and give the user a way to retry. If confirmation takes longer than expected, show “Still waiting for Zappi,” retain the last reported mode, and handle later readings without replaying the feedback. Reuse the existing command and status paths. Apply the same feedback model to Libbi controls only where the UI can verify their outcomes, and retain Eddi’s available readings and supported actions.

| Moment | Visual treatment |
| --- | --- |
| Press or focus | Immediate state with a 120–160 ms color or opacity transition. |
| Section or chart load | A 160–220 ms fade in reserved space. Keep numbers still on ordinary polls. |
| Device confirmation | A 260 ms inline highlight. Try three faint particles inside the status area, fading within 520 ms. Run it once when the mode is observed to change to the requested value. |
| Energy overview | Optional after the initial release. Try a single sweep on a fresh, nonzero grid reading, using the measured import or export direction. Show static values and direction at all times. |

Use CSS for brief opacity and transform effects. Respect `prefers-reduced-motion` with immediate, static states, and skip decorative motion while the page is hidden. Keep effects outside the reading and control areas, with no animation library or additional polling. Replace rotating Alexa tips with a static example and an expandable list of commands. Only draw energy paths the data supports. Household totals do not identify where a device drew its energy.

## 3. Welcome and setup

Lead with what people can do with Zappi, Libbi and Eddi and one clearly named Amazon sign-in action. Add a lightweight preview of the dashboard and a responsive walkthrough poster that loads the video on demand. Keep Alexa, help and support easy to find below the main action. In registration, keep the stepper and make each step’s field, validation, and help explicit. Show the hub API key as plain text during entry so users can check what they pasted. Omit it from the review and clear it after registration. Put each help snippet alongside its field. Keep the existing sign-in and registration integrations.

If the browser finds an expired Amazon session on load, show the session-expiry message on the welcome screen. For people viewing an open workspace, show an inline sign-in banner and keep the last readings and their timestamps visible. Pause polling and device controls. Recheck expiry when the page regains focus or becomes visible and show the same banner if MyZappi rejects the active token. Open Amazon in a separate pop-up, then resume reads in the same workspace after MyZappi verifies the matching account. Mark readings live when the fresh responses arrive. Keep open editors and their drafts mounted beneath the existing sign-in dialog and let people retry interrupted saves themselves.

The website uses `GET /session` to identify the account before opening the workspace. If that route returns 404 on an older API, the workspace opens and uses its existing authenticated requests. `POST /session/renew` verifies the new Amazon bearer token and refreshes the MyZappi session cookie only when the account matches. In-place sign-in needs both routes. **Sign in and reopen** opens Amazon in a separate window using the SDK callback. After successful sign-in, clear the old MyZappi cookie and mount a fresh workspace for the signed-in account. When a draft is open, offer **Back to draft** and require confirmation before starting a fresh sign-in that would discard it.

## 4. Plans

Give schedules and automations distinct views within Plans. For a schedule, make the device, action, timing, recurrence, and enabled state readable in one row or card. Let the creation flow pick a device and action, then show the fields for a one-time or recurring schedule. For an automation, write conditions and actions in plain language and show enabled status alongside rule order. Let users change rule order with keyboard-accessible controls as well as drag and drop. Keep the evaluation interval visible where users create or inspect a rule.

Keep the form open during submission and preserve entries on failure. Use one short local acknowledgement when a plan is saved, with no status animation on periodic checks. A saved plan confirms that it was configured. Device status still reports whether a later command took effect.

## 5. Settings and help

Group tariff rows under one visible currency and keep import and export rates labeled in currency per kWh. Summarize when rates apply and verify that the rate windows cover the whole day before saving. Put registered devices, refresh and hub-wide unregister in their own section. Show the confirmation next to the hub and describe the scope of unregistering in plain language.

Make Alexa examples and setup troubleshooting available on demand within Help. Use expandable help for serial numbers and API keys, and link to it from the step where it applies. Keep device-specific Alexa examples near their relevant device as well.

## Acceptance criteria

- At 320px, 390px, desktop width and 200% zoom, the layout reflows without horizontal scrolling. Core device controls and section links work by keyboard and touch, show focus and have a 44px target on touch screens. Automation order can also be changed without dragging.
- Zappi, Libbi and Eddi combinations render their supported details, including accounts with no Zappi, no tariffs, or no devices. Energy distinguishes initial loading, missing, stale and measured zero. Zappi accounts retain the day picker and chart semantics, including missed samples and export direction.
- A device request can be accepted and still pending. Only a matching device read confirms it. A failed request or a delayed confirmation has a distinct message, double-taps cannot queue duplicate writes, and later polls cannot replay the animation. Announce status changes without reading out every poll.
- The reduced-motion experience conveys the same information with no particles or transitions that move content. Section navigation does not multiply requests. Script, font and image budgets remain within the current Angular build limits, and the signed-out page does not load the walkthrough video before the user opens it.
- A deadline or an active-token 401 while a tariff or plan is being edited shows one accessible sign-in dialog above the original editor. A cancelled or different-account sign-in leaves the draft in place. A successful same-account sign-in returns to the same editor, sends pending reads with the renewed credential, and sends any interrupted write only after the user retries it. An expired saved session opened in a new tab offers sign-in on the welcome page.
- An expired viewing session shows the last successful readings with a paused label. Cancelling sign-in keeps them visible. A successful same-account sign-in requests fresh readings immediately in the same tab.
- A 404 from the session lookup still opens the dashboard through authenticated device discovery. A missing renewal route or unsuccessful in-place sign-in offers a fresh sign-in through the Amazon pop-up. Reopening from localhost uses the SDK callback. If a draft is open, the person can return to it or explicitly confirm that reopening will discard it. A failed or cancelled sign-in leaves the paused workspace available for retry.
- Verify the Angular build and targeted shell, status, history and onboarding tests as each phase lands. Include browser checks for keyboard focus, reduced motion, command failure, stale readings and a slower device response.
