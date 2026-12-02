# Editing this prototype

- Keep the app dependency-free and runnable by opening index.html. Use classic scripts, relative assets, and hash navigation.
- Design reference priority: user's v1.1 UI spec, then supplied screenshots. Preserve existing visual tokens in src/styles.css unless requested otherwise.
- Edit page UI and handlers in src/app.js; put demo data and pure model logic in src/data.js.
- Keep edit drafts separate from saved state. Cancel must discard draft changes.
- Do not fabricate clinical records or claim hardware/AI integration. Keep simulation labeling.
- When changing model behavior run node tests/model.test.cjs. For UI changes check the affected flow in a browser, including a narrow screen.
- Keep assets local; do not replace with temporary remote URLs.
