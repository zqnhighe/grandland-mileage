# Grandland mileage cockpit

A static HTML, CSS and JavaScript mileage tracker for a Vauxhall Grandland on PCP, laid out like the car's digital driver display. No dependencies, build step or backend.

Open `index.html` locally, or publish the repository root with GitHub Pages.

## Agreement

- Start: 10 August 2026 at 10,994 miles
- End: 10 August 2030
- Allowance: 40,000 additional miles
- Final odometer limit: 50,994 miles

The agreement lives in the `CONFIG` block at the top of `app.js`. Everything on the page is drawn from it.

Targets use elapsed calendar days divided by 1,461, with dates read in UK time. Targets hold at the starting reading before the agreement and at the final limit after it. Display values round to the nearest mile. The steady pace is about 27.38 miles a day.

## The display

The layout follows the driver display in the current Grandland: a slim screen with a ringed readout breaking the top rule, a dial each side, a lighter "Current information" band and the odometer and range along the bottom.

- Centre ring: today's target odometer.
- Left dial: where your last reading sits against the target for the day it was taken. Blue is under, green is on target, amber is over. The full sweep is 2,000 miles each way.
- Right dial: time left on top, allowance left below. Both drain towards zero, so if the lower arc is shorter than the upper one you are using miles faster than time.
- Current information: the miles a day that keep you inside the limit from here, and the days left.
- Bottom strip: last reading, warning lamps (over target, reading due after 30 days) and the allowance left.
- Pure mode pares the display back to the target, last reading and allowance left, as the car does.

## Readings

Log a reading with the date it was taken. One reading is kept per date and the odometer cannot run backwards. The journey chart plots readings against the plan, with a projection at your average pace since the start. "So far" zooms the chart in on the agreement to date.

Readings are stored only in this browser's localStorage under `grandland-mileage-v2`. They do not sync across devices and are never committed to GitHub. Clearing browser data removes them. Export creates a CSV backup. Projections are estimates, not contractual advice.

The first version of this page kept a single reading under `grandland-mileage-v1`. That reading is carried into the new log the first time the page loads.

## Checks

Run `node tests/security.mjs` before publishing. If you edit `app.js` or `styles.css`, update the integrity values, the CSP script hash and the `?v=` values in `index.html` to match, or the browser will refuse to load them.

## GitHub Pages

In repository Settings, Pages, choose **Deploy from a branch**, select **main** and **/ (root)**, then save. The agreement details are in the source and on the page, so anyone with the link can see them. No analytics or external assets are loaded.

## Credits

Type is Barlow Semi Condensed, self-hosted under the SIL Open Font License (see `FONT-LICENSE.txt`).

Design reference: https://www.media.stellantis.com/uk-en/vauxhall/press/vauxhall-unveils-next-generation-grandland

Independent project. Not affiliated with Vauxhall.
