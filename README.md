# usage-band

A Claude Code mod that shows your Claude subscription usage in small text under the prompt box, on the model line:

```
● 11% 1h57 · 19% 2d10h        Opus 5.5  Medium  Auto
```

- first block: the 5-hour session (percent used, time until reset);
- second block: the weekly limit;
- the dot turns orange at 70% and red at 90% of the 5-hour session.

The figures are those of whichever account your Claude app is signed in with, refreshed every minute, so usage from elsewhere (claude.ai, other sessions) shows up too. The mod never sees your credentials: the app attaches the account's access to the request itself.

Requires a Claude subscription (Pro or Max). Without one, nothing is shown.

## Install

In Claude Code, type:

```
/plugin install usage-band --marketplace Floopers80/claude-usage-band
```

Answer `y` to add the marketplace, then pick a scope (usually just you). The text appears in your next session.

## Limits

- The figures come from an undocumented Claude account endpoint. If it changes, the mod falls back to the figures of the current session's last response.
- In the terminal, the text sits among the mode labels in the prompt footer.

## Master prompt button

A small ✦ at the left of the usage text rewrites the draft in the prompt box with the `prompt-master` skill (it asks for the target tool if the draft does not name one). Nothing is sent. Click again (↺) to restore the original draft. Needs the `prompt-master` skill installed.
