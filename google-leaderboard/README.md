# Shared leaderboard in a Google Sheet

The game sends the scores of players who joined to a small script in your own Google Sheet, and reads the leaderboard back from it. It is free, and players don't need a Google account.

## Set it up (about 10 minutes, easiest on a computer)

Use a personal Google account. Work and school accounts often don't allow public scripts.

1. Go to https://sheets.new and give the sheet a name, such as "LPBF leaderboard". Keep the sheet private: the game doesn't need it to be shared.
2. In the sheet, open **Extensions > Apps Script**.
3. Delete the few lines that are there, paste everything from `Code.gs`, and press **Save**.
4. Press **Deploy > New deployment**. Next to "Select type", press the gear and choose **Web app**. Set:
   - Execute as: **Me**
   - Who has access: **Anyone** (not "Anyone with Google account")
5. Press **Deploy**, then **Authorize access**, and choose your account. Google may warn that it hasn't verified this app, because you wrote it yourself. Press **Advanced**, then **Go to (your project)**, and allow it. The script asks for access to this one spreadsheet only.
6. Copy the **Web app URL**. It ends in `/exec`.
7. Open that URL in a private browser window. It should say "The leaderboard works." If it asks you to sign in, "Who has access" is not set to Anyone.
8. Put the URL between the quotes of `SCORES_URL` at the top of `profile.js`, then commit and push.

The URL is visible to anyone who looks at the game's code. That is normal: it only lets people do what the game does.

## Keep it tidy

- **Scores tab:** one row per player and layer. You can sort it and delete rows. Don't change the order of the columns.
- **Blocked names tab:** type a username here to keep it off the leaderboard.
- Changes show up in the game within about a minute.
- A player can ask you to see or delete their data. To delete it, remove their rows. Players can also do this themselves in the game.
- `CONTACT`, under `SCORES_URL` in `profile.js`, is where players can reach you. It points to the project's GitHub issues, which are public.

## Good to know

- Scores are calculated in the player's browser. The script refuses impossible scores and copied usernames, but someone who knows how can still send a made-up score. Delete it if you see one.
- When the rules or scoring of the game change, a new leaderboard starts. Older rows stay in the sheet until they are two years old.
- Laser paths are not sent. They stay in each player's browser.
- Google limits a script to 30 requests at the same moment. If it is ever too busy, the game keeps the score and sends it later.

## Change the script later

Paste the new code and save. Then go to **Deploy > Manage deployments**, press the pencil, choose **New version**, and press **Deploy**. The URL stays the same. A *new* deployment would get a different URL.
