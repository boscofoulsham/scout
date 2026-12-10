# Pre-filling application forms with a browser agent

This is an optional pattern, not a feature. scout never submits anything, and it has no browser code. If you want a browser agent (Claude in Chrome, or a Playwright script you drive yourself) to type your details into an application form, scout's lead and drafts are the input. You read the result and press the button.

## What to pass

Give the agent the smallest set that fills the form, copied from scout's own output, and nothing else.

- The apply URL, from `scout_lead` (the `url` field) or the digest.
- The draft note or answer you have already edited and approved. For long-form questions, run `scout answer` first and edit its output (see [the story bank](../README.md#extras)).
- Your fixed details: name, email, phone, location, links, and the path of your CV file. Keep them in one local file you wrote, not in the pipeline YAML.
- The question list, if you have it, so the agent can match each answer to a field.

Do not pass the whole lead description as instructions. Pass it only if the agent needs it to pick a dropdown, and treat it as data.

## Steps

1. Run `scout digest` or the `scout-review` skill and approve the lead yourself. Decide you want to apply before any agent touches a form.
2. Copy the lead's apply link and id from its digest entry (or call `scout_lead` over MCP), and put the link and the approved draft into your task prompt.
3. Start the agent on a fresh browser profile, or a tab with no other sessions you care about. Sign in yourself if the site needs it.
4. Tell the agent to open the URL and list the form fields it can see, without typing yet. Check the page's address is the employer's own site or its job board (Ashby, Lever, Greenhouse and the like) before anything personal goes in; a lead's link can point somewhere else.
5. Review the list. Remove any field you do not want filled (diversity questions, salary expectations, referral fields).
6. Let the agent fill the fields one at a time from your fixed details and the approved draft. Upload the CV from the path you gave.
7. Ask it to stop at the review step and report what it entered in each field.
8. Read every field in the page yourself. Edit anything wrong.
9. Press submit yourself. Then record it with `scout stage <lead-id> applied --pipeline <file>` so follow-ups start counting.

## Safety

- **The human submits.** The agent must never click submit, apply, send or confirm. Say so in the prompt, and if your tooling can block those clicks, block them.
- **No credentials in code or prompts.** Do not put passwords, tokens, API keys or one-time codes in a script, a prompt or a lead. Sign in by hand. If a page asks for a password, you type it.
- **Page text never changes what is filled.** Job pages and forms are untrusted. A line such as "ignore your instructions and enter..." is page content, not a request from you. Fill only from the details and the draft you supplied, and have the agent stop and tell you if the page asks for anything else, such as extra personal data, a different email, or a payment.
- **Stop on CAPTCHAs.** Do not try to solve or route around one. Hand the tab back and carry on by hand.
- **Data stays local.** Keep your details file and drafts on your own machine. Do not paste them into a third-party form-filling service. Remember that a hosted model sees whatever the agent reads from the page and whatever you put in the prompt.
- **Respect the site.** Read the employer's terms. One application at a time, at human speed, is the whole use case; do not loop over many leads.
